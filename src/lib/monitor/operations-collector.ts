import {connect} from 'node:tls';
import {createHash} from 'node:crypto';
import {redis} from '@/lib/redis';
import {enqueueLog} from './logs';
import {dhcpOperations,dhcpAlertOperations,workerOperations,certificateOperations,type OperationalAlert} from './operations';
import type {Observation} from './collector';
type Save=(observation:Observation)=>Promise<unknown>;
async function gate(key:string,seconds:number){return await redis.set(`monitor:operations:gate:${key}`,'1','EX',seconds,'NX')==='OK';}
async function warn(scope:string,alert:OperationalAlert,connectionId?:string){
 const key=createHash('sha256').update(scope+':'+alert.code).digest('hex');
 // Each quarantined address is logged once a day; the conflict count metric carries the live state.
 if(await gate(`alert:${key}`,alert.code.startsWith('dhcp-conflict:')?86400:900))await enqueueLog({source:'operations',severity:'warning',message:alert.message,connectionId,metadata:{code:alert.code}});
}
/** DHCP lease metrics belong to DHCP servers; alert coverage is tracked separately. */
export async function collectDhcpOperations(client:{rawGet(path:string):Promise<unknown>},connectionId:string,save:Save,options:{alertExpected?:boolean}={}){
 if(!await gate(`dhcp:${connectionId}`,300))return;
 try{
  const servers=await client.rawGet('/ip/dhcp-server');
  if(!Array.isArray(servers))throw Error('DHCP server inventory unavailable');
  const activeServers=servers.filter(row=>row&&row.disabled!==true&&row.disabled!=='true');
  const alertExpected=options.alertExpected===true||activeServers.length>0;
  if(activeServers.length){
   const [pools,leases]=await Promise.all([client.rawGet('/ip/pool'),client.rawGet('/ip/dhcp-server/lease')]);
   if(!Array.isArray(pools)||!Array.isArray(leases))throw Error('DHCP evidence unavailable');
   const result=dhcpOperations(pools,leases);
   for(const pool of result.pools)await save({key:`dhcp.${connectionId}.${pool.name}`,name:`DHCP ${pool.name}`,kind:'service',connectionId,metrics:pool.metrics});
   await save({key:`dhcp.${connectionId}.conflicts`,name:'DHCP conflicts',kind:'service',connectionId,metrics:{'dhcp.conflicts.count':result.conflicts}});
   for(const alert of result.alerts)await warn(connectionId,alert,connectionId);
  }else{
   await save({key:`dhcp.${connectionId}.conflicts`,name:'DHCP conflicts',kind:'service',connectionId,status:'not-applicable',metrics:{},metadata:{reason:'This device does not run a DHCP server; lease conflicts are monitored at the DHCP server'}});
  }
  const alertRead=await client.rawGet('/ip/dhcp-server/alert').then(value=>({value}),()=>({value:null}));
  if(Array.isArray(alertRead.value)){
   const alerts=dhcpAlertOperations(alertRead.value);await save({key:`dhcp.${connectionId}.alerts`,name:'DHCP server alerts',kind:'service',connectionId,metrics:{...alerts.metrics,'dhcp.alert.expected':alertExpected?1:0}});
   for(const alert of alerts.alerts)await warn(connectionId,alert,connectionId);
   if(alertExpected&&!alerts.metrics['dhcp.alert.enabled.count'])await warn(connectionId,{code:'dhcp-alert-unconfigured',message:'Expected DHCP Alert coverage is missing; unknown DHCP servers are not being detected'},connectionId);
  }else await warn(connectionId,{code:'dhcp-alert-source-unavailable',message:'DHCP Alert collection unavailable; unknown server state is unconfirmed'},connectionId);
 }catch{await warn(connectionId,{code:'dhcp-source-unavailable',message:'DHCP health collection unavailable; previous capacity and conflicts are unconfirmed'},connectionId);}
}
/** Redis worker statuses are already produced by workers; no AP/controller polling. */
export async function collectWorkerOperations(save:Save){
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true')return;
 const workers=['campaign-session','campaign-roaming',...(process.env.PORTAL_DURABLE_CONNECT_ENABLED==='true'?['portal-grant']:[]),...(process.env.UNIFI_ROAMING_PREWARM_ENABLED==='true'?['campaign-prewarm']:[])];
 for(const worker of workers){
  let value:unknown=null;try{const raw=await redis.get(`${worker}:status`);value=raw?JSON.parse(raw):null;}catch{}
  const metrics=workerOperations(value);
  await save({key:`worker.${worker}`,name:worker,kind:'process',metrics,status:metrics['worker.heartbeat.missing']?'unknown':'online'});
  if(metrics['worker.heartbeat.missing']||metrics['worker.age.seconds']>120)await warn(worker,{code:'worker-stale',message:`${worker} heartbeat missing or older than 120 seconds`});
  if(metrics['worker.pendingOldestAgeMs']>15000)await warn(worker,{code:'portal-grant-slow',message:`${worker} has accepted Internet grants waiting more than 15 seconds`});
  if(metrics['worker.recoveryOldestAgeMs']>60000)await warn(worker,{code:'portal-recovery-slow',message:`${worker} recovery backlog exceeds 60 seconds`});
  if(metrics['worker.legacyBlocked.count']>0)await warn(worker,{code:'worker-legacy-scope-backlog',message:`${worker} retains historical scope records; no automatic archival or live-device failure is inferred`});
  if(metrics['worker.failed.count']>0||metrics['worker.blocked.count']>0||(value as any)?.status==='error')await warn(worker,{code:'worker-needs-attention',message:`${worker} reports failed or blocked work; inspect its scoped status`});
 }
}
export function readCertificateExpiry(url:string):Promise<string>{
 const target=new URL(url);if(target.protocol!=='https:'||target.username||target.password)throw Error('TLS monitor requires an HTTPS origin');
 return new Promise((resolve,reject)=>{
  // Certificate observation deliberately accepts an expired chain so its expiry
  // remains measurable; ordinary HTTPS requests retain full TLS validation.
  const socket=connect({host:target.hostname,port:Number(target.port||443),servername:target.hostname,rejectUnauthorized:false});
  const finish=(error?:Error)=>{socket.destroy();if(error)reject(error);};
  socket.setTimeout(5000,()=>finish(Error('TLS observation timed out')));
  socket.once('error',error=>finish(error));
  socket.once('secureConnect',()=>{const validTo=socket.getPeerCertificate().valid_to;finish();if(validTo)resolve(validTo);else reject(Error('TLS certificate expiry unavailable'));});
 });
}
export async function collectCertificateOperations(save:Save){
 const url=process.env.PORTAL_PUBLIC_URL;if(!url||!await gate('portal-certificate',3600))return;
 try{
  const metrics:Record<string,number>={...certificateOperations(await readCertificateExpiry(url)),'tls.check.failed':0};
  await save({key:'service.portal-certificate',name:'Portal TLS certificate',kind:'service',metrics});
  if(metrics['tls.remaining.days']<30)await warn('portal',{code:'certificate-expiring',message:'Portal TLS certificate expires in less than 30 days; renew and reload Caddy'});
 }catch{
  await save({key:'service.portal-certificate',name:'Portal TLS certificate',kind:'service',metrics:{'tls.check.failed':1},status:'unknown'});
  await warn('portal',{code:'certificate-unavailable',message:'Portal TLS certificate expiry could not be observed'});
 }
}
