import {randomUUID} from 'node:crypto';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {CampaignHotspotError,normalizeMac,validMac} from './campaign-hotspot-policy';
import {campaignResetKey} from './campaign-reset-policy';
import {gatewayNetworks,gatewaySessionDeadline,hotspotRouter,isGatewaySsid,loginHotspotGuest,readHotspotSession,resolveHotspotHost,revokeHotspotGuest,type GatewayNetwork} from './hotspot-gateway';
import {sessionPolicyKey} from './campaign-session-policy';
import {listDeviceExemptions} from './unifi-exempt-store';

/**
 * Wall-clock session ledger for MikroTik Hotspot grants. The router's
 * `limit-uptime` is only a second fence: it counts online time, so the 13:30 /
 * 00:59 work Reset and campaign end are enforced here, by revoking on time.
 */
export const GATEWAY_SESSION_PREFIX='hotspotGateway:session:';
export interface GatewaySession {version:1;state:'active'|'revoked';campaignId:string;ssid:string;server:string;mac:string;ip:string;authorizedAt:number;expiresAt:number;resetEpoch?:string;revokedAt?:number;revokeReason?:string}
export function gatewaySessionKey(server:string,mac:string):string{
 const canonical=normalizeMac(mac);if(!/^[\w.-]{1,64}$/.test(server)||!validMac(canonical))throw new CampaignHotspotError('Phiên hotspot không hợp lệ.',400);
 return `${GATEWAY_SESSION_PREFIX}${server}:${canonical}`;
}
function parse(value:unknown):GatewaySession|null{
 const v=value as GatewaySession;
 return v&&v.version===1&&['active','revoked'].includes(v.state)&&typeof v.campaignId==='string'&&typeof v.server==='string'&&validMac(normalizeMac(v.mac))&&Number.isFinite(v.expiresAt)&&Number.isFinite(v.authorizedAt)?v:null;
}
async function save(session:GatewaySession):Promise<void>{
 const key=gatewaySessionKey(session.server,session.mac),value=JSON.parse(JSON.stringify(session));
 await prisma.systemSetting.upsert({where:{key},create:{key,value},update:{value}});
}
export async function listGatewaySessions(filter:{state?:GatewaySession['state'];campaignId?:string}={}):Promise<GatewaySession[]>{
 const rows=await prisma.systemSetting.findMany({where:{key:{startsWith:GATEWAY_SESSION_PREFIX},...(filter.state?{value:{path:['state'],equals:filter.state}}:{})}});
 return rows.flatMap(row=>{const s=parse(row.value);return s&&(!filter.state||s.state===filter.state)&&(!filter.campaignId||s.campaignId===filter.campaignId)?[s]:[];});
}

/** Admin Reset WiFi after this grant: the session is stale whatever its expiresAt (F-33e5914469). */
async function resetAfter(session:GatewaySession):Promise<boolean>{
 const value=(await prisma.systemSetting.findUnique({where:{key:campaignResetKey(session.campaignId)}}))?.value as {resetAt?:unknown}|undefined;
 return Number.isFinite(value?.resetAt)&&session.authorizedAt<Number(value!.resetAt);
}
/** Why an active non-meeting session must end now, or null (F-898e0141fa). */
async function campaignRevocation(session:GatewaySession,now:number):Promise<string|null>{
 const c=await prisma.campaign.findUnique({where:{id:session.campaignId},select:{active:true,endTime:true,ssid:true}});
 if(!c)return 'campaign-deleted';
 if(!c.active)return 'campaign-inactive';
 if(c.ssid.trim()!==session.ssid)return 'campaign-ssid-changed';
 return new Date(c.endTime).getTime()<=now?'campaign-ended':null;
}

/** Ledger first, then the router: the orphan sweep never sees a grant without its ledger row. */
export async function grantGatewaySession(input:{campaignId:string;network:GatewayNetwork;mac:string;ip:string;minutes:number;expiresAt?:number;resetEpoch?:string}):Promise<GatewaySession>{
 const now=Date.now();
 const session:GatewaySession={version:1,state:'active',campaignId:input.campaignId,ssid:input.network.ssid,server:input.network.server,mac:normalizeMac(input.mac),ip:input.ip,authorizedAt:now,expiresAt:input.expiresAt??now+input.minutes*60000,...(input.resetEpoch?{resetEpoch:input.resetEpoch}:{})};
 await save(session);
 try{await loginHotspotGuest({mac:session.mac,ip:session.ip,network:input.network,minutes:input.minutes});}
 catch(error){await save({...session,state:'revoked',revokedAt:Date.now(),revokeReason:'login-failed'}).catch(()=>{});throw error;}
 return session;
}

/**
 * Resume after roaming / IP change / router reboot: the ledger still holds valid consent
 * for this exact MAC (named by the router's host table), so re-login on the router with
 * only the remaining time instead of asking again. Never extends a session, never
 * resumes a revoked or expired one (Reset, campaign end and meeting rules revoke the
 * ledger first), and never crosses hotspot servers.
 */
export async function resumeGatewaySession(ip:string,network:GatewayNetwork,now=Date.now()):Promise<boolean>{
 if(await readHotspotSession(ip,network).catch(()=>null))return true;
 const mac=await resolveHotspotHost(ip,network);
 const row=await prisma.systemSetting.findUnique({where:{key:gatewaySessionKey(network.server,mac)}});
 const session=row?parse(row.value):null;
 if(!session||session.state!=='active'||session.server!==network.server||session.expiresAt-now<60000)return false;
 if(session.ssid!==network.ssid||await resetAfter(session))return false;
 if(!session.campaignId.startsWith('meeting_')&&await campaignRevocation(session,now))return false;
 if(session.campaignId.startsWith('meeting_')){
  const id=session.campaignId.slice(8),m=await prisma.attendanceSession.findUnique({where:{id},select:{status:true,endTime:true}});
  if(!m||!['ACTIVE','READY'].includes(m.status)||new Date(m.endTime).getTime()<=now)return false;
  // Same admission as the grant and the tick: registration or guest admission, room WiFi managed (F-37bb504951).
  const [{readMeetingSettings},{hasMeetingGuestAdmission}]=await Promise.all([import('@/lib/attendance/meeting-settings'),import('@/lib/attendance/meeting-guests')]);
  const settings=await readMeetingSettings(prisma,id);
  if(!settings.manageRoomWifi||!settings.attendanceEnabled)return false;
  const registration=await prisma.attendanceRegistration.findFirst({where:{sessionId:id,primaryMac:mac},select:{id:true}});
  if(!registration&&!await hasMeetingGuestAdmission(id,mac))return false;
 }
 await save({...session,ip});
 await loginHotspotGuest({mac,ip,network,minutes:Math.ceil((session.expiresAt-now)/60000)});
 console.info('[hotspot-gateway] resumed session without a new consent',{server:network.server,client:mac.slice(-5),ipChanged:session.ip!==ip,remainingMin:Math.ceil((session.expiresAt-now)/60000)});
 return true;
}

/** Wireless stations, among `macs`, that are associated to a gateway SSID right now. */
export function selectGatewayKickTargets(stations:Record<string,unknown>[],macs:string[]):string[]{
 const wanted=new Set(macs.map(normalizeMac));
 return Array.from(new Set(stations.filter(s=>s.is_wired===false&&wanted.has(normalizeMac(String(s.mac??'')))&&isGatewaySsid(String(s.essid??s.ssid??''))).map(s=>normalizeMac(String(s.mac)))));
}
type Kicker=(macs:string[])=>Promise<void>;
/** UniFi still owns the radios: a short disassociation makes the OS probe again and show the portal.
 * Only stations currently associated to a gateway SSID are kicked: a device that kept its MAC and
 * is now on WFH / Management-Wifi (or any other SSID) must never be disconnected by this. */
const defaultKicker:Kicker=async macs=>{
 if(!macs.length||process.env.HOTSPOT_GATEWAY_KICK_ON_REVOKE==='false')return;
 const [{resolveConnection},{hotspotClient,configuredHotspotSites,controllerRows}]=await Promise.all([import('./connections'),import('./campaign-hotspot')]);
 const connection=await resolveConnection('UNIFI');const client=hotspotClient(connection,configuredHotspotSites(connection)[0]);
 const targets=selectGatewayKickTargets(controllerRows(await client.siteRequest('stat/sta')),macs);
 await Promise.allSettled(targets.map(mac=>client.kickClient(mac)));
};
let kicker:Kicker=defaultKicker;
export function setGatewayKickerForTests(fn?:Kicker):void{kicker=fn??defaultKicker;}

/** Ledger first: if the router call fails the login has no live row and the orphan sweep retries it. */
async function revoke(session:GatewaySession,reason:string):Promise<void>{
 if(session.authorizedAt)await save({...session,state:'revoked',revokedAt:Date.now(),revokeReason:reason});
 await revokeHotspotGuest(session.mac);
}

/** Admin "Reset WiFi" / "Ngắt tất cả" for a gateway campaign. */
export async function resetGatewayCampaign(campaignId:string,options:{forceReauth:boolean}):Promise<{queued:number;revoked:number;failed:number}>{
 const campaign=await prisma.campaign.findUnique({where:{id:campaignId}});
 if(!campaign||!isGatewaySsid(campaign.ssid))throw new CampaignHotspotError('Không tìm thấy chiến dịch hotspot.',404);
 if(options.forceReauth){const key=campaignResetKey(campaignId),value={version:1,epoch:randomUUID(),resetAt:Date.now()};await prisma.systemSetting.upsert({where:{key},create:{key,value},update:{value}});}
 const sessions=await listGatewaySessions({state:'active',campaignId});
 // Also grants made before the ledger existed: every active login on this SSID's server.
 const servers=gatewayNetworks().filter(n=>n.ssid===campaign.ssid);
 const router=await hotspotRouter(),known=new Set(sessions.map(s=>s.server+'|'+s.mac));
 const extra:GatewaySession[]=[];
 for(const network of servers){
  const rows=await router.rawRequest(`/ip/hotspot/active?server=${encodeURIComponent(network.server)}`,'GET');
  for(const row of Array.isArray(rows)?rows as Record<string,unknown>[]:[]){
   const mac=normalizeMac(String(row['mac-address']??''));
   if(validMac(mac)&&!known.has(network.server+'|'+mac))extra.push({version:1,state:'active',campaignId,ssid:campaign.ssid,server:network.server,mac,ip:String(row.address??''),authorizedAt:0,expiresAt:0});
  }
 }
 let revoked=0,failed=0;const kicked:string[]=[];
 for(const session of [...sessions,...extra]){
  try{await revoke(session,options.forceReauth?'admin-reset':'admin-disconnect');revoked++;kicked.push(session.mac);}catch{failed++;}
 }
 await kicker(kicked).catch(()=>{});
 return {queued:sessions.length+extra.length,revoked,failed};
}

const LOCK='hotspot-gateway:worker-lock',STATUS='hotspot-gateway:status',BATCH=60,ORPHAN_GRACE_MS=60000,RETENTION_MS=7*86400000;
let lastRetention=0;
const BYPASS_COMMENT='WMK exempt';
/**
 * One pass: expire due sessions (13:30/00:59/campaign end are already in expiresAt),
 * revoke meeting grants whose registration/meeting is gone, sweep router logins
 * that have no live ledger row, and mirror exempt devices as ip-binding bypass.
 */
export async function runGatewaySessionTick(now=Date.now()):Promise<{expired:number;orphans:number;bindings:number}>{
 const networks=gatewayNetworks();if(!networks.length)return {expired:0,orphans:0,bindings:0};
 const owner=randomUUID();
 if(await redis.set(LOCK,owner,'PX',30000,'NX')!=='OK')return {expired:0,orphans:0,bindings:0};
 let expired=0,orphans=0,bindings=0,failed=0;
 try{
  const active=await listGatewaySessions({state:'active'});
  const due:{session:GatewaySession;reason:string}[]=[];
  const meetingState=new Map<string,boolean>(),campaignState=new Map<string,string|null>();
  for(const session of active){
   if(session.expiresAt<=now){due.push({session,reason:'expired'});continue;}
   if(await resetAfter(session)){due.push({session,reason:'admin-reset'});continue;}
   if(!session.campaignId.startsWith('meeting_')){
    if(!campaignState.has(session.campaignId))campaignState.set(session.campaignId,await campaignRevocation(session,now));
    const reason=campaignState.get(session.campaignId);if(reason){due.push({session,reason});continue;}
   }
   if(session.campaignId.startsWith('meeting_')){
    const id=session.campaignId.slice(8);
    if(!meetingState.has(id)){const m=await prisma.attendanceSession.findUnique({where:{id},select:{status:true,endTime:true}});meetingState.set(id,!!m&&['ACTIVE','READY'].includes(m.status)&&new Date(m.endTime).getTime()>now);}
    if(!meetingState.get(id)){due.push({session,reason:'meeting-ended'});continue;}
    const [registration,{hasMeetingGuestAdmission}]=await Promise.all([prisma.attendanceRegistration.findFirst({where:{sessionId:id,primaryMac:session.mac},select:{id:true}}),import('@/lib/attendance/meeting-guests')]);
    if(!registration&&!await hasMeetingGuestAdmission(id,session.mac))due.push({session,reason:'meeting-unregistered'});
   }
  }
  // Sessions granted with a shorter deadline than the current policy (e.g. the 240-minute
  // cap wrongly applied while "Phiên làm việc" is on) are extended in place: ledger first,
  // then a seamless router re-login with the remaining time. Never shortens a session.
  const dueKeys=new Set(due.map(d=>d.session.server+'|'+d.session.mac));
  const ends=new Map<string,number|null>(),policies=new Map<string,unknown>();
  let extended=0;
  for(const session of active){
   if(dueKeys.has(session.server+'|'+session.mac)||extended>=BATCH)continue;
   if(!ends.has(session.campaignId)){
    if(session.campaignId.startsWith('meeting_')){const m=await prisma.attendanceSession.findUnique({where:{id:session.campaignId.slice(8)},select:{endTime:true}});ends.set(session.campaignId,m?.endTime?new Date(m.endTime).getTime():null);}
    else{const c=await prisma.campaign.findUnique({where:{id:session.campaignId},select:{endTime:true}});ends.set(session.campaignId,c?.endTime?new Date(c.endTime).getTime():null);policies.set(session.campaignId,(await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(session.campaignId)}}))?.value);}
   }
   const end=ends.get(session.campaignId);if(!end)continue;
   // Campaign/meeting end moved earlier: the ledger follows it, so the tick revokes on time.
   if(end<session.expiresAt){await save({...session,expiresAt:end});continue;}
   const deadline=gatewaySessionDeadline({campaignId:session.campaignId,campaignEnd:end,mac:session.mac,authorizedAt:session.authorizedAt},policies.get(session.campaignId));
   if(deadline<=session.expiresAt+60000)continue;
   const network=networks.find(n=>n.server===session.server);if(!network)continue;
   await save({...session,expiresAt:deadline});extended++;
   try{if(await readHotspotSession(session.ip,network).then(s=>s?.mac===session.mac).catch(()=>false))await loginHotspotGuest({mac:session.mac,ip:session.ip,network,minutes:Math.ceil((deadline-now)/60000)});}
   catch{/* Device away: ledger is extended; resume re-logs it with the right time on return. */}
  }
  if(extended)console.info('[hotspot-gateway] extended sessions to the policy deadline',{extended});
  const kicked:string[]=[];
  for(const {session,reason} of due.slice(0,BATCH)){
   try{await revoke(session,reason);expired++;kicked.push(session.mac);}catch{failed++;}
  }
  await kicker(kicked).catch(()=>{});

  const router=await hotspotRouter();
  const live=new Set((await listGatewaySessions({state:'active'})).filter(s=>s.expiresAt>now).map(s=>s.server+'|'+s.mac));
  for(const network of networks){
   const rows=await router.rawRequest(`/ip/hotspot/active?server=${encodeURIComponent(network.server)}`,'GET');
   for(const row of Array.isArray(rows)?rows as Record<string,unknown>[]:[]){
    const mac=normalizeMac(String(row['mac-address']??'')),uptime=String(row.uptime??'');
    // Never race a login that is still being written: only sweep entries older than the grace.
    if(!validMac(mac)||live.has(network.server+'|'+mac)||!/[mhdw]/.test(uptime)&&Number(uptime.replace(/s$/,''))*1000<ORPHAN_GRACE_MS)continue;
    try{await revokeHotspotGuest(mac);orphans++;}catch{failed++;}
   }
  }

  // Exempt devices: permanent bypass on gateway servers, managed by comment. Never on a room
  // whose meeting requires attendance: exemption skips the guest portal, not registration (F-f83ad40964).
  const exempt=new Set((await listDeviceExemptions()).filter(d=>d.enabled).map(d=>normalizeMac(d.mac)));
  const meetingSsids=new Set((await prisma.attendanceSession.findMany({where:{status:{in:['ACTIVE','READY']},endTime:{gt:new Date(now)}},select:{ssid:true}})).map(m=>m.ssid.trim()));
  const bypassNetworks=networks.filter(n=>!meetingSsids.has(n.ssid));
  const existing=(await router.rawRequest(`/ip/hotspot/ip-binding?comment=${encodeURIComponent(BYPASS_COMMENT)}`,'GET')) as Record<string,unknown>[];
  const present=new Set<string>();
  for(const row of Array.isArray(existing)?existing:[]){
   const mac=normalizeMac(String(row['mac-address']??'')),key=`${row.server}|${mac}`;
   if(!exempt.has(mac)||!bypassNetworks.some(n=>n.server===row.server)||present.has(key)){await router.rawRequest(`/ip/hotspot/ip-binding/${encodeURIComponent(String(row['.id']))}`,'DELETE');bindings++;continue;}
   present.add(key);
  }
  for(const mac of exempt)for(const network of bypassNetworks){
   if(present.has(`${network.server}|${mac}`))continue;
   await router.rawRequest('/ip/hotspot/ip-binding','PUT',{'mac-address':mac.toUpperCase(),server:network.server,type:'bypassed',comment:BYPASS_COMMENT});bindings++;
  }
  // Revoked rows are audit history only; keep a week so the per-tick scan stays small.
  if(now-lastRetention>3600000){lastRetention=now;await prisma.systemSetting.deleteMany({where:{key:{startsWith:GATEWAY_SESSION_PREFIX},value:{path:['state'],equals:'revoked'},updatedAt:{lt:new Date(now-RETENTION_MS)}}});}
  await redis.set(STATUS,JSON.stringify({enabled:true,status:failed?'needs-attention':'healthy',lastRunAt:new Date().toISOString(),active:live.size,expired,extended,orphans,bindings,failed,pendingDue:Math.max(0,due.length-BATCH)}),'EX',120);
  return {expired,orphans,bindings};
 }catch(error){
  await redis.set(STATUS,JSON.stringify({enabled:true,status:'error',lastRunAt:new Date().toISOString(),error:'Hotspot gateway reconciliation failed; retry scheduled'}),'EX',120).catch(()=>{});
  throw error;
 }finally{
  await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end",1,LOCK,owner).catch(()=>{});
 }
}
export function startGatewaySessionWorker(intervalMs=5000):void{
 if(!gatewayNetworks().length)return;
 const timer=setInterval(()=>{void runGatewaySessionTick().catch(()=>console.error('[hotspot-gateway] session tick failed'));},intervalMs);timer.unref?.();
}
