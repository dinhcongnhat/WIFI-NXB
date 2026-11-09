import {connect} from 'node:tls';
import {createHash} from 'node:crypto';
import {redis} from '@/lib/redis';
import {enqueueLog} from './logs';
import {dhcpOperations,workerOperations,certificateOperations,type OperationalAlert} from './operations';
import type {Observation} from './collector';
type Save=(observation:Observation)=>Promise<unknown>;
async function gate(key:string,seconds:number){return await redis.set(`monitor:operations:gate:${key}`,'1','EX',seconds,'NX')==='OK';}
async function warn(scope:string,alert:OperationalAlert,connectionId?:string){
 const key=createHash('sha256').update(scope+':'+alert.code).digest('hex');
 if(await gate(`alert:${key}`,900))await enqueueLog({source:'operations',severity:'warning',message:alert.message,connectionId,metadata:{code:alert.code}});
}
/** Two router GETs per five minutes; read errors preserve prior samples. */
export async function collectDhcpOperations(client:{rawGet(path:string):Promise<unknown>},connectionId:string,save:Save){
 if(!await gate(`dhcp:${connectionId}`,300))return;
 try{
  const [pools,leases]=await Promise.all([client.rawGet('/ip/pool'),client.rawGet('/ip/dhcp-server/lease')]);
  if(!Array.isArray(pools)||!Array.isArray(leases))throw Error('DHCP evidence unavailable');
  const result=dhcpOperations(pools,leases);
  for(const pool of result.pools)await save({key:`dhcp.${connectionId}.${pool.name}`,name:`DHCP ${pool.name}`,kind:'service',connectionId,metrics:pool.metrics});
  await save({key:`dhcp.${connectionId}.conflicts`,name:'DHCP conflicts',kind:'service',connectionId,metrics:{'dhcp.conflicts.count':result.conflicts}});
  for(const alert of result.alerts)await warn(connectionId,alert,connectionId);
 }catch{await warn(connectionId,{code:'dhcp-source-unavailable',message:'DHCP health collection unavailable; previous capacity and conflicts are unconfirmed'},connectionId);}
}
/** Redis worker statuses are already produced by workers; no AP/controller polling. */
export async function collectWorkerOperations(save:Save){
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true')return;
 const workers=['campaign-session','campaign-roaming',...(process.env.UNIFI_ROAMING_PREWARM_ENABLED==='true'?['campaign-prewarm']:[])];
 for(const worker of workers){
  let value:unknown=null;try{const raw=await redis.get(`${worker}:status`);value=raw?JSON.parse(raw):null;}catch{}
  const metrics=workerOperations(value);
  await save({key:`worker.${worker}`,name:worker,kind:'process',metrics,status:metrics['worker.heartbeat.missing']?'unknown':'online'});
  if(metrics['worker.heartbeat.missing']||metrics['worker.age.seconds']>120)await warn(worker,{code:'worker-stale',message:`${worker} heartbeat missing or older than 120 seconds`});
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
