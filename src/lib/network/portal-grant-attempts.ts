import {createHash,randomUUID} from 'node:crypto';
import {encryptCredentials,decryptCredentials} from './secrets';
import {normalizeMac,validMac,CampaignHotspotError} from './campaign-hotspot-policy';
/** A device that stays off every candidate AP has left. After ~90s of backoff
 * the attempt sleeps as DEVICE_AWAY: its consent is kept, but no AP or switch
 * reads are spent on it until the worker sees the MAC associated again (or the
 * consent deadline passes). The returning visitor does not click again. */
export const ASSOCIATION_RETRY_LIMIT=8;
/** A lease/identity mismatch that persists this many tries is a denial, not a transient (F-a0e47fc235). */
export const DHCP_RETRY_LIMIT=6;
export const DEVICE_AWAY='DEVICE_AWAY';
export type GrantState='accepted'|'resolving'|'granting'|'confirming'|'ready'|'retryable'|'expired'|'denied';
export interface GrantContext {mac:string;ssid:string;apMac:string;unifiSite:string;campaignId:string;resetEpoch?:string;device:string;attendanceSessionId:string;templateId:string;revisionId:string}
type Db={portalGrantAttempt:{upsert:(args:any)=>Promise<any>;findUnique:(args:any)=>Promise<any>;updateMany:(args:any)=>Promise<{count:number}>}};
function contextKey(context:GrantContext):string {const {apMac,...identity}=context;return createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(identity).sort(([a],[b])=>a.localeCompare(b))))).digest('hex');}
export async function acceptPortalGrant(db:Db,input:{token:string;context:GrantContext;connectionId:string;wlanId:string;sourceIp:string|null;expiresAt:Date;now?:Date}):Promise<any>{
 const now=input.now??new Date(),key=contextKey(input.context),scopeKey=createHash('sha256').update([input.connectionId,input.wlanId,key].join(':')).digest('hex');
 const create=()=>({id:randomUUID(),scopeKey,contextKey:key,connectionId:input.connectionId,site:input.context.unifiSite,campaignId:input.context.campaignId,wlanId:input.wlanId,mac:input.context.mac,apMac:input.context.apMac,epoch:input.context.resetEpoch??'',sourceIp:input.sourceIp,encryptedContext:encryptCredentials({apiKey:input.token}),acceptedAt:now,expiresAt:input.expiresAt,state:'accepted',retryAt:now});
 let row=await db.portalGrantAttempt.upsert({where:{scopeKey},create:create(),update:{}});
 if(row.expiresAt<=now||row.state==='denied'||row.state==='expired'){
  await db.portalGrantAttempt.updateMany({where:{id:row.id,revision:row.revision},data:{scopeKey:'retired:'+row.id,state:'expired',revision:{increment:1}}});
  row=await db.portalGrantAttempt.upsert({where:{scopeKey},create:create(),update:{}});
 }
 // Only a new explicit, validated click may rebind a changed DHCP address or
 // recheck a completed attempt after roaming. Status polling cannot write.
 if(row.sourceIp!==input.sourceIp||row.errorCode===DEVICE_AWAY||(row.state==='ready'&&now.getTime()-new Date(row.updatedAt??row.acceptedAt).getTime()>5000)){
  await db.portalGrantAttempt.updateMany({where:{id:row.id,revision:row.revision,leaseUntil:null},data:{sourceIp:input.sourceIp,state:'accepted',retryAt:now,retries:0,errorCode:null,revision:{increment:1}}});
  row=await db.portalGrantAttempt.findUnique({where:{id:row.id}});
 }
 return row;
}
export async function readPortalGrantStatus(db:Db,id:string,context:GrantContext,now=new Date()):Promise<any>{
 const row=await db.portalGrantAttempt.findUnique({where:{id}});
 if(!row||row.contextKey!==contextKey(context))throw new CampaignHotspotError('Không xác minh được lượt kết nối.',403);
 return row.expiresAt<=now?{...row,state:'expired'}:row;
}
export interface GrantProcessor {record?:(timing:Record<string,number|string>)=>void;now?:Date;validate:(token:string,row:any)=>Promise<void>;source:(source:string|null,mac:string)=>Promise<unknown>;authorize:(token:string,acceptedAt:number,beforeNative:()=>Promise<void>)=>Promise<{redirect:string}>}
/** CAS claim survives process restarts; native grant still holds the existing MAC lease. */
export async function processPortalGrantAttempt(db:Db,id:string,deps:GrantProcessor):Promise<void>{
 const started=performance.now(),timings:Record<string,number|string>={};
 const measure=async<T>(key:string,work:()=>Promise<T>)=>{const at=performance.now();try{return await work();}finally{timings[key]=Math.round(performance.now()-at);}};
 const now=deps.now??new Date(),row=await db.portalGrantAttempt.findUnique({where:{id}});
 if(!row||['ready','denied','expired'].includes(row.state)||row.leaseUntil&&row.leaseUntil>now||row.retryAt>now)return;
 const revision=row.revision+1,leaseUntil=new Date(now.getTime()+90000);
 if(!(await db.portalGrantAttempt.updateMany({where:{id,revision:row.revision},data:{state:'resolving',leaseUntil,revision:{increment:1}}})).count)return;
 const assertClaim=async()=>{
  const current=await db.portalGrantAttempt.findUnique({where:{id}}),clock=deps.now??new Date();
  if(!current||current.revision!==revision||!current.leaseUntil||current.leaseUntil<=clock||current.expiresAt<=clock)throw Object.assign(new Error('Attempt lease lost'),{attemptCode:'ATTEMPT_LEASE_LOST'});
 };
 const update=async(data:any)=>{if(!(await db.portalGrantAttempt.updateMany({where:{id,revision},data})).count)throw Object.assign(new Error('Attempt revision changed'),{attemptCode:'ATTEMPT_LEASE_LOST'});};
 if(row.expiresAt<=now){await update({state:'expired',leaseUntil:null});return;}
 try{
  const token=decryptCredentials(row.encryptedContext).apiKey;if(!token)throw new CampaignHotspotError('Invalid frozen consent',403);
  await measure('contextMs',()=>deps.validate(token,row));await assertClaim();await measure('sourceMs',()=>deps.source(row.sourceIp,row.mac));await assertClaim();
  // The lease and consent deadline are checked again at the write boundary.
  if(row.expiresAt<=(deps.now??new Date())){await update({state:'expired',leaseUntil:null});return;}
  await update({state:'granting'});
  const beforeNative=async()=>{await assertClaim();await deps.source(row.sourceIp,row.mac);await assertClaim();};
  const result=await measure('authorizationMs',()=>deps.authorize(token,new Date(row.acceptedAt).getTime(),beforeNative));
  await assertClaim();
  timings.outcome='ready';await update({state:'ready',redirectUrl:result.redirect,errorCode:null,leaseUntil:null});
 }catch(error){
  if((error as any)?.attemptCode==='ATTEMPT_LEASE_LOST')return;
  const diagnostic=String((error as any)?.diagnosticCode||''),dhcpTransient=/^DHCP_/.test(diagnostic)&&(diagnostic==='DHCP_UNAVAILABLE'||row.retries+1<DHCP_RETRY_LIMIT);
  const status=Number((error as any)?.status),policyChanged=(error as any)?.constructor?.name==='GuestPortalChangedError',denied=policyChanged||status>=400&&status<500&&status!==408&&status!==409&&status!==429&&!dhcpTransient;
  const code=diagnostic|| (policyChanged?'PORTAL_SESSION_REFRESH':status===403?'SOURCE_OR_POLICY_CHANGED':status===409?'ASSOCIATION_PENDING':status===408?'AP_TIMEOUT':'GRANT_UNAVAILABLE');
  const departed=!denied&&code==='ASSOCIATION_PENDING'&&row.retries+1>=ASSOCIATION_RETRY_LIMIT;
  timings.outcome=departed?DEVICE_AWAY:code;await update({state:denied?'denied':'retryable',errorCode:departed?DEVICE_AWAY:code,retries:{increment:1},retryAt:new Date(now.getTime()+Math.min(15000,1000*2**Math.min(row.retries,4))),leaseUntil:null});
 }finally{deps.record?.({...timings,queuedMs:Math.max(0,now.getTime()-new Date(row.acceptedAt).getTime()),totalMs:Math.round(performance.now()-started)});}
}

/** Empty allowlist deliberately keeps the existing path until canary validation. */
export function portalDurableConnectEnabled(mac:string,env:Record<string,string|undefined>=process.env):boolean {
 if(env.PORTAL_DURABLE_CONNECT_ENABLED!=='true')return false;
 const canonical=normalizeMac(mac);if(!validMac(canonical))return false;
 const configured=env.PORTAL_DURABLE_CONNECT_CANARY_MACS??'';
 return configured==='*'||configured.split(',').map(normalizeMac).includes(canonical);
}
