import {NATIVE_GRANT_BUDGET_MS} from './campaign-session-policy';
import {prisma} from '@/lib/prisma';
import type {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {CampaignHotspotError,normalizeMac,normalizeSsid,validMac} from './campaign-hotspot-policy';
import type {CampaignSessionScope} from './campaign-sessions';
const PREFIX='campaignHotspot:reconnectPulse:';
export async function readBlockingGuestPulses(connectionId:string,site:string):Promise<Array<{association?:PulseAssociation}>> {
 if(![connectionId,site].every(s=>/^[a-zA-Z\d_-]{1,100}$/.test(s)))throw Error('Invalid pulse scope');
 const records=await prisma.systemSetting.findMany({where:{key:{startsWith:PREFIX+connectionId+':'+site+':'}}});
 return records.flatMap(row=>{const p=intent(row.value);if(row.key!==keyFor(p)||p.connectionId!==connectionId||p.site!==site)throw Error('Pulse owner mismatch');return p.status==='blocking'?[{association:p.association}]:[];});
}
interface Controller {siteRequest(path:string):Promise<unknown>;blockClient(mac:string):Promise<boolean>;unblockClient(mac:string):Promise<boolean>}
type Scope=CampaignSessionScope&{expiresAt?:number;resetQueuedAt?:number;resetBoundaryAt?:number;authorizedAt?:number;authorizationResetEpoch?:string;accessMode?:string;nativeExpiresAt?:number;nativeAuthorizedAt?:number};
export interface PulseAssociation {apMac:string;uptime:number|null;observedAt:number}
interface PulseOptions {whileBlocked?:()=>Promise<void>;association?:PulseAssociation;holdMs?:number;deferRelease?:boolean}
interface Intent {version:1;opId:string;connectionId:string;site:string;mac:string;generation:string;status:'blocking'|'done';releaseAt:number;completed:boolean;association?:PulseAssociation}
const rows=(v:unknown):Record<string,any>[]=>{const d=(v as {data?:unknown})?.data;if(!Array.isArray(d))throw new CampaignHotspotError('Không đọc được trạng thái kết nối lại.',502);return d;};
// One normalized MAC form for keys and comparisons, like sessionKey/exemptionKey (F-2e59a95691).
const keyFor=(s:Pick<Scope,'connectionId'|'site'|'mac'>)=>PREFIX+[s.connectionId,s.site,normalizeMac(s.mac)].join(':');
export async function ownedGuestPulseBlocking(scope:Pick<Scope,'connectionId'|'site'|'mac'>):Promise<boolean>{
 const row=await prisma.systemSetting.findUnique({where:{key:keyFor(scope)}});if(!row)return false;const p=intent(row.value);
 return p.connectionId===scope.connectionId&&p.site===scope.site&&p.mac===normalizeMac(scope.mac)&&p.status==='blocking';
}
function generation(s:Scope){return JSON.stringify([s.campaignId,s.wlanId,s.authorizedAt,s.expiresAt,s.resetQueuedAt,s.authorizationResetEpoch]);}
/** Preserve the reset cutoff independently of the zero-expiry revocation intent. */
export function guestResetBoundary(scope:Scope):number|null{
 const boundary=scope.resetBoundaryAt??(typeof scope.expiresAt==='number'&&scope.expiresAt>0?scope.expiresAt:scope.resetQueuedAt);
 return typeof boundary==='number'&&Number.isFinite(boundary)&&boundary>0?boundary:null;
}
/** Call only with independently verified same-WLAN AP association uptime. */
export function associationAfterGuestReset(scope:Scope,uptime:number|null,observedAt=Date.now()):boolean{
 const boundary=guestResetBoundary(scope);
 return scope.accessMode!=='exempt'&&typeof scope.expiresAt==='number'&&Number.isFinite(scope.expiresAt)&&scope.expiresAt>=0&&scope.expiresAt<=observedAt&&boundary!==null&&boundary<=observedAt&&typeof uptime==='number'&&Number.isFinite(uptime)&&uptime>=0&&observedAt-uptime*1000>=boundary+3000;
}
export function guestPulseEligible(scope:Scope):boolean{
 const cutoff=Date.parse(process.env.UNIFI_PORTAL_RESET_PULSE_AFTER??''),boundary=guestResetBoundary(scope),now=Date.now();
 return Number.isFinite(cutoff)&&scope.accessMode!=='exempt'&&typeof scope.expiresAt==='number'&&Number.isFinite(scope.expiresAt)&&scope.expiresAt>=0&&scope.expiresAt<=now&&boundary!==null&&boundary>=cutoff&&boundary<=now+5000;
}
export async function readCompletedGuestPulse(scope:Scope):Promise<{association?:PulseAssociation}|null>{
 if(!guestPulseEligible(scope))return null;const row=await prisma.systemSetting.findUnique({where:{key:keyFor(scope)}});if(!row)return null;const p=intent(row.value);return p.connectionId===scope.connectionId&&p.site===scope.site&&p.mac===normalizeMac(scope.mac)&&p.status==='done'&&p.completed&&p.generation===generation(scope)?{association:p.association}:null;
}
function intent(v:unknown):Intent{
 const p=v as Intent;if(p?.association&&(!validMac(p.association.apMac)||!Number.isFinite(p.association.observedAt)||p.association.uptime!==null&&(!Number.isFinite(p.association.uptime)||p.association.uptime<0)))throw Error('Invalid association witness');if(!p||p.version!==1||!['blocking','done'].includes(p.status)||!validMac(p.mac)||![p.connectionId,p.site].every(s=>typeof s==='string'&&/^[a-zA-Z\d_-]{1,100}$/.test(s))||typeof p.opId!=='string'||typeof p.generation!=='string'||!Number.isFinite(p.releaseAt)||typeof p.completed!=='boolean')throw Error('Invalid reconnect recovery intent');return p;
}
function json(p:Intent):Prisma.InputJsonValue{return JSON.parse(JSON.stringify(p));}
async function save(key:string,p:Intent){const value=json(p);await prisma.systemSetting.upsert({where:{key},create:{key,value},update:{value}});}
const releases=new Map<string,Promise<void>>();
async function release(client:Controller,key:string,p:Intent):Promise<void>{
 const id=key+':'+p.opId,existing=releases.get(id);if(existing)return existing;
 const pending=releaseOwned(client,key,p);releases.set(id,pending);
 try{await pending;}finally{if(releases.get(id)===pending)releases.delete(id);}
}
async function releaseOwned(client:Controller,key:string,p:Intent):Promise<void>{
 // Recovery only removes a block we own. It never creates a grant or revokes a
 // newer login; it also runs independently of the expiry worker/MAC lease.
 const current=await prisma.systemSetting.findUnique({where:{key}});
 if(!current||intent(current.value).opId!==p.opId||intent(current.value).status==='done')return;
 let last:unknown;
 for(let attempt=0;attempt<3;attempt++)try{
  if(!await client.unblockClient(p.mac))throw Error('Unblock refused');
  const users=rows(await client.siteRequest('rest/user')).filter(u=>normalizeMac(u.mac)===p.mac);
  if(users.length!==1||users[0].blocked===true)throw Error('Unblock not confirmed');
  await prisma.systemSetting.updateMany({where:{key,AND:[{value:{path:['opId'],equals:p.opId}},{value:{path:['status'],equals:'blocking'}}]},data:{value:json({...p,status:'done'})}});return;
 }catch(error){last=error;}
 throw last??Error('Unblock failed');
}
/** Called only after fresh AP proof on the owned WLAN, inside the session lease. */
export async function pulseUniFiGuest(client:Controller,scope:Scope,check:()=>Promise<void>,wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms)),options:PulseOptions={}):Promise<boolean>{
 if(!guestPulseEligible(scope))return false;
 scope={...scope,mac:normalizeMac(scope.mac)};
 if(!validMac(scope.mac)||![scope.connectionId,scope.site].every(s=>/^[a-zA-Z\d_-]{1,100}$/.test(s)))throw Error('Invalid pulse scope');
 const key=keyFor(scope),epoch=generation(scope);
 const prior=await prisma.systemSetting.findUnique({where:{key}});
 if(prior){const p=intent(prior.value);if(p.connectionId!==scope.connectionId||p.site!==scope.site||p.mac!==scope.mac)throw Error('Pulse owner mismatch');if(p.status!=='done')throw new CampaignHotspotError('Đang mở lại kết nối WiFi; vui lòng chờ.',503);if(p.generation===epoch&&p.completed===true){if(options.whileBlocked){if(rows(await client.siteRequest('stat/guest')).some(g=>normalizeMac(g.mac)===scope.mac&&g.expired===false))throw new CampaignHotspotError('Có phiên mới sau khi mở lại; không thu hồi.',503);await check();await options.whileBlocked();}return true;}}
 const [users,grants,stations]=await Promise.all(['rest/user','stat/guest','stat/sta'].map(async path=>rows(await client.siteRequest(path))));
 const user=users.filter(u=>normalizeMac(u.mac)===scope.mac),live=stations.filter(s=>normalizeMac(s.mac)===scope.mac);
 if(user.length!==1||user[0].blocked===true)throw new CampaignHotspotError('Thiết bị đã bị chặn bởi chính sách khác.',503);
 const active=grants.filter(g=>normalizeMac(g.mac)===scope.mac&&g.expired===false);const ownedOldGrant=options.whileBlocked&&active.length===1&&Number.isFinite(scope.authorizedAt)&&Number.isFinite(scope.nativeExpiresAt)&&typeof active[0].start==='number'&&Math.abs(active[0].start*1000-(scope.nativeAuthorizedAt??scope.authorizedAt!))<=(scope.nativeAuthorizedAt!==undefined?NATIVE_GRANT_BUDGET_MS+1000:5000)&&typeof active[0].end==='number'&&active[0].end>0&&active[0].end*1000<=scope.nativeExpiresAt!+1000;
 if(active.length&&!ownedOldGrant)throw new CampaignHotspotError('Có phiên cấp quyền mới; không ngắt kết nối.',503);
 if(live.length>1||live.some(s=>s.is_wired!==false||normalizeSsid(s.essid??s.ssid)!==normalizeSsid(scope.ssid)||((s.wlanconf_id??s.wlan_id)&&(s.wlanconf_id??s.wlan_id)!==scope.wlanId)))throw new CampaignHotspotError('Thiết bị đã chuyển mạng; không ngắt kết nối.',503);
 await check();
 // Persist BEFORE the native mutation. An independent timer recovers an owned
 // block even if the process crashes before finally, including at startup.
 const holdMs=options.holdMs??8000;if(!Number.isInteger(holdMs)||holdMs<8000||holdMs>15000)throw Error('Invalid disconnect hold');let holdUntil=0;
 let deferred=false;
 let p:Intent={version:1,opId:randomUUID(),connectionId:scope.connectionId,site:scope.site,mac:scope.mac,generation:epoch,association:options.association,status:'blocking',releaseAt:Date.now()+20000,completed:false};
 await save(key,p);
 try{
  await check();if(!await client.blockClient(scope.mac))throw new CampaignHotspotError('Không thể ngắt tạm thiết bị.',502);
  const blocked=rows(await client.siteRequest('rest/user')).filter(u=>normalizeMac(u.mac)===scope.mac);
  if(blocked.length!==1||blocked[0].blocked!==true)throw Error('Temporary block not confirmed');
  holdUntil=Date.now()+holdMs;p={...p,releaseAt:options.whileBlocked?Date.now()+45000:holdUntil+2000};await save(key,p);
  if(options.whileBlocked){await check();await options.whileBlocked();}
  if(options.deferRelease){p={...p,releaseAt:holdUntil,completed:true};await save(key,p);deferred=true;await check();return true;}
  if(Date.now()<holdUntil)await wait(holdUntil-Date.now());p={...p,completed:true};await save(key,p);
 }finally{if(!deferred){if(options.whileBlocked&&holdUntil>Date.now())await wait(holdUntil-Date.now());await release(client,key,p);}}
 await check();return true;
}
export async function recoverGuestPulses(resolveClient:(connectionId:string,site:string)=>Promise<Controller>):Promise<void>{
 const records=await prisma.systemSetting.findMany({where:{key:{startsWith:PREFIX}}});let next=0,failures=0;
 const due=records.filter(r=>{try{const p=intent(r.value);return r.key===keyFor(p)&&p.status==='blocking'&&p.releaseAt<=Date.now();}catch{return false;}});
 await Promise.all(Array.from({length:Math.min(4,due.length)},async()=>{while(next<due.length){const r=due[next++];try{const p=intent(r.value);await release(await resolveClient(p.connectionId,p.site),r.key,p);}catch{failures++;}}}));
 if(failures)throw Error(`Reconnect release needs retry: ${failures}`);
}
const state=globalThis as unknown as {guestPulseTimer?:ReturnType<typeof setTimeout>};
export function startGuestPulseRecovery(resolveClient:(connectionId:string,site:string)=>Promise<Controller>):void{
 if(process.env.APP_SERVER_MODE!=='backend'||state.guestPulseTimer)return;
 const tick=async()=>{try{await recoverGuestPulses(resolveClient);}catch{console.error('Portal reconnect release pending; retrying.');}finally{state.guestPulseTimer=setTimeout(()=>void tick(),1000);state.guestPulseTimer.unref?.();}};
 state.guestPulseTimer=setTimeout(()=>void tick(),100);state.guestPulseTimer.unref?.();
}
