import {assertManagedMeetingAdmission} from '@/lib/attendance/meeting-admission';
import {ownedGuestPulseBlocking} from './unifi-guest-pulse';
import {measurePortalAuthorization} from './portal-authorization-timing';
import {rollingWorkResetEnabled,workResetDrainEnabled,workAccessLease,queuedWorkResetDue,needsRollingWorkAdoption,nativeWorkSessionDeadline} from './campaign-session-policy';
import {advanceDeviceWorkReset} from './campaign-reset-policy';
import {normalizeSsid} from './campaign-hotspot-policy';
import {readUnifiPortalAssociation} from './unifi-portal-association';
import {randomUUID} from 'node:crypto';
import {Prisma} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {campaignResetEpoch} from './campaign-reset-policy';
import {readDeviceExemption} from './unifi-exempt-store';
import {CampaignHotspotError,GuestClientPendingError,GuestAuthorizationPendingError,normalizeMac,validMac} from './campaign-hotspot-policy';
import {readSessionPolicyConfig,nextWorkSessionBoundary,previousWorkSessionBoundary,workSessionDeadline,hasWorkSessionNativeCap,nativeGrantMinutes,NATIVE_GRANT_BUDGET_MS,sessionPolicyKey,SESSION_PREFIX} from './campaign-session-policy';
export type SessionFailureReason='unknown-station'|'ap-timeout'|'controller-timeout'|'revoke-readback'|'controller-refused'|'other';
export function sessionFailureReason(error:unknown):SessionFailureReason{
 const e=error as {message?:string;sessionStage?:string};const message=e?.message??'';
 if(/UnknownStation|unknown station/i.test(message))return 'unknown-station';
 if(/timeout|timed out|abort/i.test(message))return e?.sessionStage==='reconnect'||e?.sessionStage==='cache-cleanup'?'ap-timeout':'controller-timeout';
 if(e?.sessionStage==='native-readback')return 'revoke-readback';
 if(e?.sessionStage==='native-revoke')return 'controller-refused';
 return 'other';
}
export interface CampaignSessionScope {campaignId:string;connectionId:string;site:string;wlanId:string;ssid:string;mac:string;apMac:string}
export interface CampaignGuestSession extends CampaignSessionScope {version:1;state:'pending'|'active'|'waiting'|'revoked'|'released';authorizedAt:number;expiresAt:number;revokedAt?:number;accessMode?:'exempt';resetRequired?:boolean;cachePending?:string[];authorizationPendingUntil?:number;authorizationAttempts?:number;authorizationLastSentAt?:number;nativeExpiresAt?:number;nativeAuthorizedAt?:number;workResetAt?:number;workResetQueueVersion?:1;workResetNativeReady?:boolean;authorizationResetEpoch?:string;relativeGrantPending?:boolean;relativeGrantMinutes?:number;resetQueuedAt?:number;resetBoundaryAt?:number;retryAttempts?:number;retryAt?:number;lastFailureReason?:SessionFailureReason;redirectUrl?:string}
export interface SessionController {
 authorizeGuest(mac:string,minutes:number,apMac?:string):Promise<boolean>;
 unauthorizeGuest(mac:string):Promise<boolean>;
 kickClient(mac:string):Promise<boolean>;
 siteRequest(path:string):Promise<unknown>;
 reconnectGuest?(scope:CampaignSessionScope,assertLease?:()=>Promise<void>):Promise<'reconnected'|'offline'|'skipped'>;
 resetGuestWithPulse?(scope:CampaignGuestSession,revoke:()=>Promise<void>,assertLease:()=>Promise<void>):Promise<void>;
 clearGuestCache?(scope:CampaignSessionScope,pending?:string[],assertLease?:()=>Promise<void>):Promise<string[]>;
}
const RENEW="if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) else return 0 end";
const RELEASE="if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
export function sessionKey(scope:Pick<CampaignSessionScope,'connectionId'|'site'|'mac'>):string {
 if(![scope.connectionId,scope.site].every(id=>/^[a-zA-Z\d_-]{1,100}$/.test(id))||!validMac(normalizeMac(scope.mac)))throw new CampaignHotspotError('Thông tin phiên WiFi không hợp lệ.');
 return `${SESSION_PREFIX}${scope.connectionId}:${scope.site}:${normalizeMac(scope.mac)}`;
}
export function parseGuestSession(value:unknown):CampaignGuestSession {
 const s=value as CampaignGuestSession;
 if(!s||(s.workResetQueueVersion!==undefined&&s.workResetQueueVersion!==1)||(s.nativeAuthorizedAt!==undefined&&(!Number.isFinite(s.nativeAuthorizedAt)||s.nativeAuthorizedAt<0))||(s.workResetAt!==undefined&&(!Number.isFinite(s.workResetAt)||s.workResetAt<=0))||(s.workResetNativeReady!==undefined&&typeof s.workResetNativeReady!=='boolean')||(s.resetBoundaryAt!==undefined&&(!Number.isFinite(s.resetBoundaryAt)||s.resetBoundaryAt<=0))||(s.authorizationAttempts!==undefined&&(!Number.isInteger(s.authorizationAttempts)||s.authorizationAttempts<1||s.authorizationAttempts>3))||(s.authorizationLastSentAt!==undefined&&(!Number.isFinite(s.authorizationLastSentAt)||s.authorizationLastSentAt<0))||(s.relativeGrantMinutes!==undefined&&(!Number.isInteger(s.relativeGrantMinutes)||s.relativeGrantMinutes<1||s.relativeGrantMinutes>1440))||(s.relativeGrantPending!==undefined&&typeof s.relativeGrantPending!=='boolean')||(s.resetQueuedAt!==undefined&&(!Number.isFinite(s.resetQueuedAt)||s.resetQueuedAt<0))||(s.lastFailureReason!==undefined&&!['unknown-station','ap-timeout','controller-timeout','revoke-readback','controller-refused','other'].includes(s.lastFailureReason))||(s.retryAttempts!==undefined&&(!Number.isInteger(s.retryAttempts)||s.retryAttempts<0||s.retryAttempts>1000))||(s.retryAt!==undefined&&(!Number.isFinite(s.retryAt)||s.retryAt<0))||(s.authorizationResetEpoch!==undefined&&(typeof s.authorizationResetEpoch!=='string'||s.authorizationResetEpoch.length>300))||(s.nativeExpiresAt!==undefined&&(!Number.isFinite(s.nativeExpiresAt)||s.nativeExpiresAt<0))||(s.authorizationPendingUntil!==undefined&&(!Number.isFinite(s.authorizationPendingUntil)||s.authorizationPendingUntil<0))||(s.cachePending!==undefined&&(!Array.isArray(s.cachePending)||s.cachePending.length>500||s.cachePending.some(mac=>!validMac(mac))))||(s.resetRequired!==undefined&&typeof s.resetRequired!=='boolean')||(s.accessMode!==undefined&&s.accessMode!=='exempt')||s.version!==1||!['pending','active','waiting','revoked','released'].includes(s.state)||!Number.isFinite(s.authorizedAt)||!Number.isFinite(s.expiresAt)||![s.campaignId,s.wlanId].every(id=>typeof id==='string'&&/^[a-zA-Z\d_-]{1,100}$/.test(id))||typeof s.ssid!=='string'||!s.ssid||!validMac(normalizeMac(s.apMac)))throw new CampaignHotspotError('Dữ liệu phiên WiFi không hợp lệ.',503);
 sessionKey(s);return s;
}
export async function withGuestLease<T>(key:string,work:(assertLease:()=>Promise<void>)=>Promise<T>):Promise<T> {
 const lock='campaign-session-lock:'+key;const owner=randomUUID();let lost=false;
 if(await measurePortalAuthorization('lease',()=>redis.set(lock,owner,'PX',60000,'NX'))!=='OK')throw new CampaignHotspotError('Phiên WiFi đang được xử lý. Vui lòng thử lại.',409);
 const check=async()=>{if(lost||Number(await redis.eval(RENEW,1,lock,owner,60000))!==1){lost=true;throw new CampaignHotspotError('Không thể giữ khóa xử lý phiên WiFi.',503);}};
 const timer=setInterval(()=>{void check().catch(()=>{lost=true;});},15000);timer.unref?.();
 try {await check();return await work(check);}finally{clearInterval(timer);await redis.eval(RELEASE,1,lock,owner).catch(()=>{});}
}
export async function saveGuestSession(key:string,value:CampaignGuestSession):Promise<void> {
 if(sessionKey(value)!==key)throw new CampaignHotspotError('Định danh phiên WiFi không khớp.',503);
 const json={...value} as Prisma.InputJsonValue;
 await measurePortalAuthorization('save',()=>prisma.systemSetting.upsert({where:{key},create:{key,value:json},update:{value:json}}));
}
/** One fresh read per HTTP request; the pending page resumes the same durable grant. */
async function confirmGuestAuthorization(readLive:(confirmOnAp?:boolean)=>Promise<Record<string,unknown>>):Promise<boolean>{
 try{return (await measurePortalAuthorization('apSnapshot2',()=>readLive(true))).authorized===true;}catch(error){if(error instanceof CampaignHotspotError&&!(error instanceof GuestClientPendingError)&&error.status<500)throw error;return false;}
}
export async function assertNativeGrantBudget(client:SessionController,scope:CampaignSessionScope,sentAt:number,check:()=>Promise<void>):Promise<void>{
 if(Date.now()-sentAt>NATIVE_GRANT_BUDGET_MS){await check();await client.unauthorizeGuest(scope.mac);throw new CampaignHotspotError('UniFi phản hồi quá thời hạn cấp quyền. Sẽ đối soát lại phiên WiFi.',502);}
}
async function initialRelativeNativeEnd(client:SessionController,scope:CampaignSessionScope,campaignEnd:number,check:()=>Promise<void>):Promise<number|null>{
 const grants=stationRows(await measurePortalAuthorization('statGuest',()=>client.siteRequest('stat/guest'))).filter(g=>normalizeMac(g.mac)===normalizeMac(scope.mac)&&g.expired===false);
 if(grants.length!==1||typeof grants[0].end!=='number'||!Number.isFinite(grants[0].end)||grants[0].end<=0)return null;
 const end=grants[0].end*1000;if(end>campaignEnd){await check();await client.unauthorizeGuest(scope.mac);throw new CampaignHotspotError('UniFi cấp quyền vượt thời hạn chiến dịch.',502);}
 return end;
}
/** Reject controller evidence of an overlong native grant while the caller holds its MAC lease. */
export async function verifyNativeDeadline(client:SessionController,scope:CampaignSessionScope&{workResetAt?:number},deadline:number,check:()=>Promise<void>):Promise<void>{
 deadline=nativeWorkSessionDeadline(scope,deadline);
 const grants=stationRows(await measurePortalAuthorization('statGuest',()=>client.siteRequest('stat/guest'))).filter(g=>normalizeMac(g.mac)===normalizeMac(scope.mac)&&g.expired===false);
 if(grants.some(g=>typeof g.end==='number'&&Number.isFinite(g.end)&&g.end*1000>deadline)){
  await check();if(!await client.unauthorizeGuest(scope.mac))throw new CampaignHotspotError('Không thể thu hồi quyền WiFi vượt thời hạn portal.',502);
  throw new CampaignHotspotError('UniFi cấp quyền vượt thời hạn portal. Vui lòng kết nối lại.',502);
 }
}
function workSessionEndingError(deadline:number):CampaignHotspotError {
 const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}).format(new Date(deadline));
 return new CampaignHotspotError(`Phiên làm việc ${deadline>Date.now()?'sắp':'đã'} Reset lúc ${time} (giờ Việt Nam). Vui lòng kết nối lại sau mốc này.`);
}
export async function authorizeTimedGuest(scope:CampaignSessionScope,client:SessionController,campaignEnd:Date,readLive:(confirmOnAp?:boolean)=>Promise<Record<string,unknown>>,requireExempt=false,expectedResetEpoch?:string,recovery?:CampaignGuestSession,consentAt?:number,beforeNative?:()=>Promise<void>,onAuthorized?:(session:CampaignGuestSession,check:()=>Promise<void>)=>Promise<void>):Promise<void> {
 const key=sessionKey(scope);
 if(consentAt!==undefined&&(!Number.isFinite(consentAt)||consentAt<=0||consentAt>Date.now()))throw new CampaignHotspotError('Thời điểm xác thực WiFi không hợp lệ.',403);
 await withGuestLease(key,async check=>{
  const managedMeeting=await assertManagedMeetingAdmission(scope);
  if(managedMeeting&&requireExempt)throw new CampaignHotspotError('WiFi phòng họp yêu cầu điểm danh và bấm Kết nối.',403);
  const callerBeforeNative=beforeNative;
  beforeNative=async()=>{await assertManagedMeetingAdmission(scope);await callerBeforeNative?.();};
  // A failed pre-native check ends the durable intent: recovery must never replay a
  // pending record whose policy/gate/source check did not pass (F-841a667ac2).
  const preNative=async(intent:CampaignGuestSession)=>{try{await beforeNative!();}catch(error){await check().then(()=>saveGuestSession(key,{...intent,expiresAt:0,authorizationPendingUntil:0})).catch(()=>{});throw error;}};
  const record=await prisma.systemSetting.findUnique({where:{key}});let prior=record?parseGuestSession(record.value):null;const policy=readSessionPolicyConfig((await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(scope.campaignId)}}))?.value);if(prior?.campaignId===scope.campaignId)prior={...prior,expiresAt:workSessionDeadline(prior,policy)};
  if(recovery&&(!prior||prior.state!=='pending'||prior.resetRequired||!prior.authorizationPendingUntil||prior.expiresAt<=Date.now()||(['campaignId','wlanId','ssid','authorizedAt','expiresAt','authorizationResetEpoch'] as const).some(k=>prior![k]!==recovery[k])))return;
  if(await ownedGuestPulseBlocking(scope))throw new GuestAuthorizationPendingError();
  const startingEpoch=await campaignResetEpoch(prisma,scope.campaignId,scope.mac);
  if(expectedResetEpoch!==undefined&&startingEpoch!==expectedResetEpoch)throw new CampaignHotspotError('Phiên portal đã bị Reset. Vui lòng mở lại trang WiFi.',403);
  // Every success path, including an existing active grant, must confirm the
  // current AP's enforcement rather than trusting a lagging controller inform.
  let current=await measurePortalAuthorization('apSnapshot1',()=>readLive(true));
  const exempt=managedMeeting?null:await readDeviceExemption(scope);
  const assertWorkSessionCurrent=async(deadline:number)=>{
   if(exempt)return;
   if(Date.now()>=deadline)throw workSessionEndingError(deadline);
   if(await campaignResetEpoch(prisma,scope.campaignId,scope.mac)!==startingEpoch)throw new CampaignHotspotError('Phiên portal đã bị Reset. Vui lòng mở lại trang WiFi và kết nối lại.',403);
   if(Date.now()>=deadline)throw workSessionEndingError(deadline);
  };
  await assertWorkSessionCurrent(Infinity);
  if(requireExempt&&prior?.resetRequired)throw new CampaignHotspotError('Vui lòng bấm Kết nối để xác thực lại sau Reset WiFi.',403);
  if(requireExempt&&!exempt)throw new CampaignHotspotError('Thiết bị không còn được miễn xác thực.',409);
  let resuming=prior?.state==='pending'&&prior.authorizationPendingUntil!==undefined&&prior.campaignId===scope.campaignId&&prior.wlanId===scope.wlanId&&prior.ssid===scope.ssid&&prior.expiresAt>Date.now()&&Boolean(prior.accessMode==='exempt')===Boolean(exempt)&&!prior.resetRequired?prior:null;
  if(resuming){
   // Retry a lost native delivery, not the consent. Persist the attempt before RPC
   // so simultaneous requests/restarts cannot renew the window or flood the AP.
   const attempts=resuming.authorizationAttempts??1,lastSent=resuming.authorizationLastSentAt??resuming.authorizedAt;
   if(current.authorized!==true&&(resuming.authorizationPendingUntil??0)>Date.now()&&attempts<3&&Date.now()-lastSent>=10000){
    const retryDeadline=Math.min(resuming.expiresAt,campaignEnd.getTime()),sentAt=Date.now();
    const minutes=exempt?1440:nativeGrantMinutes(nativeWorkSessionDeadline(resuming,retryDeadline,campaignEnd.getTime()),sentAt);
    if(minutes<1)throw workSessionEndingError(retryDeadline);
    await check();await assertWorkSessionCurrent(retryDeadline);
    resuming={...resuming,authorizationAttempts:attempts+1,authorizationLastSentAt:sentAt,apMac:normalizeMac(current.ap_mac??scope.apMac)};
    await saveGuestSession(key,resuming);await check();await assertWorkSessionCurrent(retryDeadline);
    await preNative(resuming);await check();await assertWorkSessionCurrent(retryDeadline);let accepted=false;try{accepted=await client.authorizeGuest(resuming.mac,minutes,resuming.apMac);}catch{}
    if(!exempt){
     await assertNativeGrantBudget(client,resuming,sentAt,check);
     if(Date.now()>=retryDeadline||await campaignResetEpoch(prisma,scope.campaignId,scope.mac)!==startingEpoch){await check();await client.unauthorizeGuest(resuming.mac);await assertWorkSessionCurrent(retryDeadline);}
    }
    if(!accepted)throw new GuestAuthorizationPendingError();
    if(!exempt)await verifyNativeDeadline(client,resuming,retryDeadline,check);
    resuming={...resuming,...(!exempt?{nativeAuthorizedAt:sentAt,nativeExpiresAt:sentAt+NATIVE_GRANT_BUDGET_MS+minutes*60000}:{})};
    await check();await assertWorkSessionCurrent(retryDeadline);await saveGuestSession(key,resuming);
    current=await readLive(true);
   }
   if(resuming.relativeGrantPending&&(current.authorized===true||(resuming.authorizationPendingUntil??0)>Date.now())){
    const end=await initialRelativeNativeEnd(client,resuming,campaignEnd.getTime(),check);if(end===null)throw new GuestAuthorizationPendingError();
    resuming={...resuming,authorizedAt:(resuming.authorizationAttempts??1)>1?resuming.authorizedAt:end-(resuming.relativeGrantMinutes??policy.sessionMinutes)*60000,expiresAt:Math.min(end,resuming.expiresAt,workSessionDeadline(resuming,policy)),nativeExpiresAt:end,relativeGrantPending:false};await check();await assertWorkSessionCurrent(end);await saveGuestSession(key,resuming);
   }
   if(current.authorized===true){
    if(!policy.workSessionEnabled||exempt||hasWorkSessionNativeCap(resuming,resuming.expiresAt)){if(!exempt)await verifyNativeDeadline(client,resuming,resuming.expiresAt,check);await check();await assertWorkSessionCurrent(resuming.expiresAt);await saveGuestSession(key,{...resuming,apMac:scope.apMac,state:'active',authorizationPendingUntil:0});await assertWorkSessionCurrent(resuming.expiresAt);await onAuthorized?.({...resuming,apMac:scope.apMac,state:'active',authorizationPendingUntil:0},check);return;}
    prior={...resuming,state:'active'};
   }else {
    if((resuming.authorizationPendingUntil??0)>Date.now())throw new GuestAuthorizationPendingError();
    // The browser's bounded attempt has ended. A later explicit request may
    // retry delivery using the ORIGINAL consent deadline; it must not be stuck
    // in this pending record until the next reset or a private-MAC change.
   }
  }
  if(exempt){
   if(prior?.accessMode==='exempt'&&prior.state==='active'&&prior.campaignId===scope.campaignId&&prior.wlanId===scope.wlanId&&prior.expiresAt>Date.now()+12*60*60000&&current.authorized===true){if(prior.authorizationPendingUntil){await check();await saveGuestSession(key,{...prior,authorizationPendingUntil:0});}await onAuthorized?.(prior,check);return;}
   const value:CampaignGuestSession={...scope,mac:normalizeMac(scope.mac),version:1,state:'pending',authorizationResetEpoch:startingEpoch,accessMode:'exempt',authorizationAttempts:1,authorizationLastSentAt:Date.now(),authorizedAt:Date.now(),expiresAt:Date.now()+1440*60000,authorizationPendingUntil:Date.now()+45000};
   await check();await saveGuestSession(key,value);
   await check();await preNative(value);await check();let accepted:boolean;try{accepted=await client.authorizeGuest(value.mac,1440,normalizeMac(current.ap_mac??scope.apMac));}catch{throw new GuestAuthorizationPendingError();}if(!accepted){await check();await saveGuestSession(key,{...value,expiresAt:0,authorizationPendingUntil:0});throw new CampaignHotspotError('UniFi từ chối miễn xác thực WiFi.',502);}
   if(await confirmGuestAuthorization(readLive)){await check();await saveGuestSession(key,{...value,apMac:scope.apMac,state:'active',authorizationPendingUntil:0});await onAuthorized?.({...value,apMac:scope.apMac,state:'active',authorizationPendingUntil:0},check);return;}
   throw new GuestAuthorizationPendingError();
  }
  // Repeated clicks and reconnecting with an active grant do not reset the deadline.
  const continuing=prior?.accessMode!=='exempt'&&(prior?.state==='active'||prior?.state==='pending')&&prior.campaignId===scope.campaignId&&prior.wlanId===scope.wlanId&&prior.expiresAt>Date.now()?prior:null;
  if(continuing?.state==='active'&&current.authorized===true&&(!policy.workSessionEnabled||hasWorkSessionNativeCap(continuing,continuing.expiresAt))){await verifyNativeDeadline(client,continuing,continuing.expiresAt,check);await assertWorkSessionCurrent(continuing.expiresAt);if(continuing.authorizationPendingUntil){await check();await saveGuestSession(key,{...continuing,authorizationPendingUntil:0});await assertWorkSessionCurrent(continuing.expiresAt);}await onAuthorized?.(continuing,check);return;}
  const drain=workResetDrainEnabled()&&policy.workSessionEnabled;
  const deadline=continuing?(drain&&continuing.workResetQueueVersion!==1?workAccessLease(campaignEnd.getTime()):Math.min(continuing.expiresAt,campaignEnd.getTime())):policy.workSessionEnabled?(workResetDrainEnabled()?workAccessLease(campaignEnd.getTime()):Math.min(nextWorkSessionBoundary(Date.now(),scope.mac),campaignEnd.getTime())):null;
  // Native minute precision ends access early rather than crossing the Portal cutoff.
 const rolling=rollingWorkResetEnabled()&&policy.workSessionEnabled&&deadline===nextWorkSessionBoundary(Date.now(),scope.mac);
  const workResetAt=drain&&continuing?.workResetAt!==undefined&&continuing.workResetQueueVersion!==1?previousWorkSessionBoundary(continuing.workResetAt):(continuing?.workResetAt??(drain?nextWorkSessionBoundary(continuing?Math.max(continuing.authorizedAt,policy.workSessionEnabledAt!):Date.now()):(rolling?deadline!:undefined)));
  const workResetQueueVersion=continuing?.workResetQueueVersion??(drain?1 as const:undefined);
  const nativeDeadline=deadline===null?null:nativeWorkSessionDeadline({workResetAt,workResetQueueVersion},deadline,campaignEnd.getTime());
  const minutes=policy.workSessionEnabled?nativeGrantMinutes(nativeDeadline!,Date.now()):Math.min(deadline?nativeGrantMinutes(deadline,Date.now()):policy.sessionMinutes,nativeGrantMinutes(campaignEnd.getTime(),Date.now()));
  if(minutes<1)throw policy.workSessionEnabled?workSessionEndingError(deadline!):new CampaignHotspotError('Chiến dịch sắp kết thúc. Vui lòng thử lại sau.');
  const started=continuing?.authorizedAt??consentAt??Date.now();const initialRelative=!continuing&&!policy.workSessionEnabled&&consentAt===undefined;
  let value:CampaignGuestSession={...scope,mac:normalizeMac(scope.mac),version:1,state:'pending',...(workResetQueueVersion?{workResetQueueVersion}:{}),...(workResetAt!==undefined?{workResetAt,workResetNativeReady:false}:{}),...(continuing?.redirectUrl?{redirectUrl:continuing.redirectUrl}:{}),authorizationResetEpoch:startingEpoch,authorizationAttempts:1,authorizationLastSentAt:Date.now(),authorizedAt:started,expiresAt:deadline??(started+minutes*60000+NATIVE_GRANT_BUDGET_MS),...(initialRelative?{relativeGrantPending:true,relativeGrantMinutes:minutes}:{}),authorizationPendingUntil:Math.min(deadline??(started+minutes*60000),Date.now()+45000)};
  await check();await saveGuestSession(key,value); // durable intent before any grant, including ambiguous timeouts
  await check();await assertWorkSessionCurrent(value.expiresAt);const grantAt=Date.now();const grantMinutes=initialRelative?Math.min(minutes,nativeGrantMinutes(campaignEnd.getTime(),grantAt)):nativeGrantMinutes(nativeWorkSessionDeadline(value,value.expiresAt,campaignEnd.getTime()),grantAt);
  if(grantMinutes<1){await check();await saveGuestSession(key,{...value,expiresAt:0,authorizationPendingUntil:0});throw workSessionEndingError(value.expiresAt);}
  await preNative(value);await check();await assertWorkSessionCurrent(value.expiresAt);let accepted:boolean;try{accepted=await measurePortalAuthorization('grant',()=>client.authorizeGuest(value.mac,grantMinutes,normalizeMac(current.ap_mac??scope.apMac)));}catch{throw new GuestAuthorizationPendingError();}if(!accepted){await check();await saveGuestSession(key,{...value,expiresAt:0,authorizationPendingUntil:0});throw new CampaignHotspotError('UniFi từ chối cấp quyền WiFi.',502);}
  await assertNativeGrantBudget(client,value,grantAt,check);
  {
   // A durable intent is not proof that UniFi accepted its native timeout.
   value={...value,...(value.workResetAt!==undefined?{workResetNativeReady:true}:{}),nativeAuthorizedAt:grantAt,nativeExpiresAt:grantAt+NATIVE_GRANT_BUDGET_MS+grantMinutes*60000};
   if(initialRelative){
    const end=await initialRelativeNativeEnd(client,value,campaignEnd.getTime(),check);
    if(end===null){await check();await saveGuestSession(key,value);throw new GuestAuthorizationPendingError();}
    value={...value,authorizedAt:end-grantMinutes*60000,expiresAt:end,nativeExpiresAt:end,relativeGrantPending:false,relativeGrantMinutes:grantMinutes};
   }
   await check();await assertWorkSessionCurrent(value.expiresAt);await saveGuestSession(key,value);await assertWorkSessionCurrent(value.expiresAt);
  }
  const confirmed=await confirmGuestAuthorization(readLive);await assertWorkSessionCurrent(value.expiresAt);
  if(confirmed){await verifyNativeDeadline(client,value,value.expiresAt,check);await check();await assertWorkSessionCurrent(value.expiresAt);await saveGuestSession(key,{...value,apMac:scope.apMac,state:'active',authorizationPendingUntil:0});await assertWorkSessionCurrent(value.expiresAt);await onAuthorized?.({...value,apMac:scope.apMac,state:'active',authorizationPendingUntil:0},check);return;}
  throw new GuestAuthorizationPendingError();
 });
}
/** Paced deployment migration: only a still-active, independently observed grant
 * receives the future individual cutoff. The original consent time survives. */
export async function adoptRollingWorkSession(key:string,expected:CampaignSessionScope,client:SessionController,campaignEnd:Date,readLive:()=>Promise<Record<string,unknown>>):Promise<'adopted'|'ineligible'> {
 return withGuestLease(key,async check=>{
  const row=await prisma.systemSetting.findUnique({where:{key}});if(!row)return 'ineligible';
  const current=parseGuestSession(row.value),policy=readSessionPolicyConfig((await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(current.campaignId)}}))?.value);
  if(key!==sessionKey(current)||['campaignId','connectionId','site','wlanId','ssid','mac'].some(k=>current[k as keyof CampaignSessionScope]!==expected[k as keyof CampaignSessionScope])||!needsRollingWorkAdoption(current,policy)||workSessionDeadline(current,policy)<=Date.now())return 'ineligible';
  const epoch=await campaignResetEpoch(prisma,current.campaignId,current.mac);if(current.authorizationResetEpoch!==undefined&&current.authorizationResetEpoch!==epoch)return 'ineligible';
  const live=await readLive();if(live.authorized!==true||normalizeMac(live.mac)!==current.mac||normalizeSsid(live.essid??live.ssid)!==current.ssid||live.is_wired!==false||((live.wlanconf_id??live.wlan_id)&&(live.wlanconf_id??live.wlan_id)!==current.wlanId)||!validMac(normalizeMac(live.ap_mac)))return 'ineligible';
  const grants=stationRows(await client.siteRequest('stat/guest')).filter(g=>normalizeMac(g.mac)===current.mac&&g.expired===false);
  if(grants.length!==1||typeof grants[0].end!=='number'||grants[0].end*1000<=Date.now())return 'ineligible';
  const drain=workResetDrainEnabled(),scheduled=drain?(current.workResetAt!==undefined?previousWorkSessionBoundary(current.workResetAt):nextWorkSessionBoundary(Math.max(current.authorizedAt,policy.workSessionEnabledAt!))):(current.workResetAt??nextWorkSessionBoundary(Math.max(current.authorizedAt,policy.workSessionEnabledAt!),current.mac)),deadline=drain?workAccessLease(campaignEnd.getTime()):Math.min(scheduled,campaignEnd.getTime());
  if(deadline<=Date.now()||(!drain&&deadline!==scheduled))return 'ineligible';
  const value:CampaignGuestSession={...current,apMac:normalizeMac(live.ap_mac),expiresAt:deadline,workResetAt:scheduled,...(drain?{workResetQueueVersion:1 as const}:{}),workResetNativeReady:false,authorizationResetEpoch:epoch};
  await check();if(await campaignResetEpoch(prisma,current.campaignId,current.mac)!==epoch)return 'ineligible';
  await saveGuestSession(key,value);const sent=Date.now(),minutes=nativeGrantMinutes(nativeWorkSessionDeadline(value,deadline,campaignEnd.getTime()),sent);if(minutes<1)return 'ineligible';
  await check();if(!await client.authorizeGuest(value.mac,minutes,value.apMac))return 'ineligible';
  await assertNativeGrantBudget(client,value,sent,check);
  if(await campaignResetEpoch(prisma,current.campaignId,current.mac)!==epoch){await check();await client.unauthorizeGuest(value.mac);return 'ineligible';}
  await verifyNativeDeadline(client,value,deadline,check);await check();await saveGuestSession(key,{...value,workResetNativeReady:true,nativeAuthorizedAt:sent,nativeExpiresAt:sent+NATIVE_GRANT_BUDGET_MS+minutes*60000});return 'adopted';
 });
}
function stationRows(response:unknown):Record<string,unknown>[] {
 const rows=(response as {data?:unknown})?.data;
 if(!Array.isArray(rows))throw new CampaignHotspotError('Không đọc được thiết bị WiFi.',502);
 return rows;
}
function uniqueStation(response:unknown,mac:string):Record<string,unknown>|undefined {
 const rows=stationRows(response).filter(row=>normalizeMac(row.mac)===mac);
 if(rows.length>1)throw new CampaignHotspotError('Thiết bị WiFi không rõ định danh.',503);
 return rows[0];
}
async function sessionStep<T>(stage:'native-revoke'|'native-readback'|'cache-cleanup'|'reconnect',work:()=>Promise<T>):Promise<T>{
 try{return await work();}catch(error){throw Object.assign(error instanceof Error?error:new CampaignHotspotError('Không thể xử lý phiên WiFi.',502),{sessionStage:stage});}
}
/** The caller first verifies that this site/WLAN is still an owned open campaign WLAN. */
export async function expireTimedGuest(key:string,client:SessionController,expected?:CampaignSessionScope & Partial<Pick<CampaignGuestSession,'authorizedAt'|'expiresAt'|'state'|'resetRequired'|'authorizationResetEpoch'>>):Promise<'revoked'|'waiting'|'skipped'|'not-due'> {
 return withGuestLease(key,async check=>{
  const record=await prisma.systemSetting.findUnique({where:{key}});if(!record)return 'not-due';
  let value=parseGuestSession(record.value);if(expected&&(value.campaignId!==expected.campaignId||value.wlanId!==expected.wlanId||value.ssid!==expected.ssid||value.site!==expected.site||value.connectionId!==expected.connectionId))return 'not-due';if(sessionKey(value)!==key)throw new CampaignHotspotError('Định danh phiên WiFi không khớp.',503);
  if(expected&&'authorizedAt' in expected&&expected.authorizationResetEpoch!==value.authorizationResetEpoch)return 'not-due';
  if(expected&&(['authorizedAt','expiresAt','state','resetRequired','authorizationResetEpoch'] as const).some(field=>field in expected&&value[field]!==expected[field]))return 'not-due';
  if((value.retryAt??0)>Date.now())return 'not-due';
  try{
  // Exemption never covers a managed meeting grant: authorizeTimedGuest ignores it there too (F-9430d39a73).
  if(!value.resetRequired&&!value.campaignId.startsWith('meeting_')&&await readDeviceExemption(value))return 'not-due';
  const policy=readSessionPolicyConfig((await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(value.campaignId)}}))?.value);
  if(queuedWorkResetDue(value,policy)){
   // The MAC lease and expected-generation checks above fence the actual turn.
   // Nothing changes on the other queued devices when this intent is persisted.
   value={...value,state:'pending',expiresAt:0,authorizationPendingUntil:0,resetQueuedAt:Date.now(),resetBoundaryAt:value.workResetAt};
   await check();await saveGuestSession(key,value);
  }
  if(policy.workSessionEnabled&&value.accessMode!=='exempt'&&['active','pending'].includes(value.state)&&!value.resetRequired){
   const expiresAt=workSessionDeadline(value,policy);
   if(expiresAt!==value.expiresAt){value={...value,expiresAt};await check();await saveGuestSession(key,value);}
   // Legacy grants need a bounded native timeout as well as the durable worker deadline.
   if(value.state==='active'&&value.expiresAt>Date.now()&&!hasWorkSessionNativeCap(value,value.expiresAt)){
    const minutes=nativeGrantMinutes(value.expiresAt,Date.now());
    if(minutes<1){value={...value,expiresAt:Date.now()};await check();await saveGuestSession(key,value);}
    else {const live=uniqueStation(await client.siteRequest('stat/sta'),value.mac);
     if(live&&normalizeSsid(live.essid??live.ssid)===normalizeSsid(value.ssid)&&live.is_wired===false&&(!(live.wlanconf_id??live.wlan_id)||(live.wlanconf_id??live.wlan_id)===value.wlanId)&&live.authorized===true){
      await check();const grantMinutes=nativeGrantMinutes(value.expiresAt,Date.now());
      if(grantMinutes<1){value={...value,expiresAt:Date.now()};await saveGuestSession(key,value);}
      else {const sentAt=Date.now(),nativeExpiresAt=sentAt+NATIVE_GRANT_BUDGET_MS+grantMinutes*60000;if(!await client.authorizeGuest(value.mac,grantMinutes,normalizeMac(live.ap_mac??value.apMac)))throw new CampaignHotspotError('Không thể áp dụng mốc Reset phiên WiFi.',502);await assertNativeGrantBudget(client,value,sentAt,check);await verifyNativeDeadline(client,value,value.expiresAt,check);await check();value={...value,nativeExpiresAt,nativeAuthorizedAt:sentAt};await saveGuestSession(key,value);}
     }
    }
   }
  }
  if(value.state==='revoked'&&value.cachePending?.length&&client.clearGuestCache){const cachePending=await sessionStep('cache-cleanup',()=>client.clearGuestCache!(value,value.cachePending,check));await check();await saveGuestSession(key,{...value,cachePending});return cachePending.length?'waiting':'not-due';}
  if(value.state==='revoked'||value.state==='released'||(value.accessMode!=='exempt'&&value.state==='active'&&value.expiresAt>Date.now()))return 'not-due';
  if(value.state==='pending'&&value.accessMode!=='exempt'&&!value.resetRequired&&value.expiresAt>Date.now()&&(value.authorizationPendingUntil??0)>Date.now())return 'not-due';
  if(rollingWorkResetEnabled()&&policy.workSessionEnabled&&value.workResetAt!==undefined&&value.workResetAt<=Date.now()){
   const boundary=previousWorkSessionBoundary(value.workResetAt);if(value.authorizedAt<boundary)await advanceDeviceWorkReset(prisma,value.campaignId,value.mac,policy,boundary,check);
  }
  const live=uniqueStation(await client.siteRequest('stat/sta'),value.mac);
  const outside=live&&(normalizeSsid(live.essid??live.ssid)!==normalizeSsid(value.ssid)||live.is_wired!==false||((live.wlanconf_id??live.wlan_id)&&(live.wlanconf_id??live.wlan_id)!==value.wlanId));
  const cacheScope=!outside&&live&&validMac(normalizeMac(live.ap_mac))?{...value,apMac:normalizeMac(live.ap_mac)}:value;
  // A browser may close as soon as Internet opens. Reconcile the accepted grant instead of undoing it.
  if(value.state==='pending'&&value.accessMode!=='exempt'&&!value.resetRequired&&value.expiresAt>Date.now()&&value.authorizationPendingUntil!==undefined&&live&&!outside&&live.authorized===true){
   let confirmed=false;try{confirmed=(await readUnifiPortalAssociation(client,value.connectionId,{mac:value.mac,ssid:value.ssid,apMac:cacheScope.apMac,unifiSite:value.site},value.wlanId,undefined,true)).authorized===true;}catch{}
   if(confirmed&&value.relativeGrantPending){
    const end=await initialRelativeNativeEnd(client,value,value.expiresAt,check);
    if(end===null)confirmed=false;else{value={...value,authorizedAt:end-(value.relativeGrantMinutes??policy.sessionMinutes)*60000,expiresAt:Math.min(end,workSessionDeadline(value,policy)),nativeExpiresAt:end,relativeGrantPending:false};await check();await saveGuestSession(key,value);}
   }
   if(confirmed&&(!policy.workSessionEnabled||hasWorkSessionNativeCap(value,value.expiresAt))){await verifyNativeDeadline(client,value,value.expiresAt,check);await check();if(value.expiresAt>Date.now()){await saveGuestSession(key,{...cacheScope,state:'active',authorizationPendingUntil:0});return 'not-due';}}
  }
  if(process.env.UNIFI_WORK_RESET_DRAIN_ENABLED==='true'&&value.state==='pending'&&value.accessMode!=='exempt'&&!value.resetRequired&&value.expiresAt>Date.now()&&value.authorizationPendingUntil!==undefined)return 'not-due';
  // A non-guest association must not retain this old campaign's site-wide guest grant. Never kick it.
  if(outside&&live.is_guest!==false)return 'skipped';
  if((outside&&value.state==='waiting'&&value.revokedAt)||(!live&&value.state==='waiting')){
   // A waiting MAC may still be associated on its AP after the controller drops
   // its station row. Never disturb an unknown newer site-wide native grant.
   if(!live&&client.reconnectGuest&&await sessionStep('native-readback',async()=>stationRows(await client.siteRequest('stat/guest')).some(g=>normalizeMac(g.mac)===value.mac&&g.expired===false)))return 'waiting';
   let cachePending=value.cachePending;
   if((cachePending===undefined||cachePending.length>0)&&client.clearGuestCache){cachePending=await sessionStep('cache-cleanup',()=>client.clearGuestCache!(value,value.cachePending,check));await check();await saveGuestSession(key,{...value,cachePending});}
   if(!live&&client.reconnectGuest){
    await check();const result=await sessionStep('reconnect',()=>client.reconnectGuest!(value,check));
    if(result==='skipped')return 'skipped';
    if(result==='reconnected'){await check();await saveGuestSession(key,{...value,state:'revoked',cachePending:cachePending??[],revokedAt:Date.now()});return cachePending?.length?'waiting':'revoked';}
   }
   return 'waiting';
  }
  // Native expiry can remove the grant before this durable ledger is reconciled.
  // An offline MAC with no active grant needs cache cleanup, not a repeated revoke.
  let cachePending:string[]=[];
  const revoke=async()=>{
  const alreadyExpired=!live&&await sessionStep('native-readback',async()=>!stationRows(await client.siteRequest('stat/guest')).some(g=>normalizeMac(g.mac)===value.mac&&g.expired===false));
  if(!alreadyExpired)await sessionStep('native-revoke',async()=>{await check();if(!await client.unauthorizeGuest(value.mac))throw new CampaignHotspotError('Không thể thu hồi quyền WiFi.',502);});
  await sessionStep('native-readback',async()=>{for(let attempt=0;attempt<5;attempt++){if(attempt){await new Promise(r=>setTimeout(r,500));await check();}const grants=stationRows(await client.siteRequest('stat/guest'));if(!grants.some(g=>normalizeMac(g.mac)===value.mac&&g.expired===false))return;}throw new CampaignHotspotError('Quyền guest vẫn còn hiệu lực; sẽ thử lại.',502);});
  cachePending=client.clearGuestCache?await sessionStep('cache-cleanup',()=>client.clearGuestCache!(cacheScope,value.cachePending,check)):[];
  };
  if(!outside&&value.accessMode!=='exempt'&&value.expiresAt<=Date.now()&&client.resetGuestWithPulse)await client.resetGuestWithPulse(cacheScope,revoke,check);else await revoke();
  const beforeKick=uniqueStation(await client.siteRequest('stat/sta'),value.mac);
  if(beforeKick&&(normalizeSsid(beforeKick.essid??beforeKick.ssid)!==normalizeSsid(value.ssid)||beforeKick.is_wired!==false||((beforeKick.wlanconf_id??beforeKick.wlan_id)&&(beforeKick.wlanconf_id??beforeKick.wlan_id)!==value.wlanId))){
   if(beforeKick.is_guest!==false)return 'skipped';
   await check();await saveGuestSession(key,{...value,state:'waiting',cachePending,revokedAt:Date.now()});return 'waiting';
  }
  if(rollingWorkResetEnabled()&&value.workResetAt!==undefined&&await ownedGuestPulseBlocking(cacheScope)){await check();await saveGuestSession(key,{...cacheScope,state:'revoked',cachePending,revokedAt:Date.now()});return cachePending.length?'waiting':'revoked';}
  let reconnected=false;
  if(client.reconnectGuest){const result=await sessionStep('reconnect',()=>client.reconnectGuest!(cacheScope,check));if(result==='skipped')return 'skipped';reconnected=result==='reconnected';}
  else if(beforeKick){await check();if(!await client.kickClient(value.mac))throw new CampaignHotspotError('Không thể ngắt thiết bị WiFi.',502);}
  const after=uniqueStation(await client.siteRequest('stat/sta'),value.mac);
  if(after&&(normalizeSsid(after.essid??after.ssid)!==normalizeSsid(value.ssid)||after.is_wired!==false))return 'skipped';
  if(after?.authorized===true)throw new CampaignHotspotError('Thiết bị vẫn còn quyền truy cập; sẽ thử lại.',502);
  const observed=client.reconnectGuest?reconnected:Boolean(live||beforeKick);
  await check();await saveGuestSession(key,{...cacheScope,state:observed?'revoked':'waiting',cachePending,revokedAt:Date.now()});
  return observed&&!cachePending.length?'revoked':'waiting';
  }catch(error){
   // The lease still fences this generation; failed ownership checks never write retry metadata.
   await check();const current=await prisma.systemSetting.findUnique({where:{key}});
   if(current){const stored=parseGuestSession(current.value);if(stored.authorizedAt===value.authorizedAt&&stored.campaignId===value.campaignId&&stored.wlanId===value.wlanId&&stored.authorizationResetEpoch===value.authorizationResetEpoch){
    const retryAttempts=Math.min((stored.retryAttempts??0)+1,1000);await check();await saveGuestSession(key,{...stored,retryAttempts,retryAt:retryAttempts>=3?Date.now()+60000:Date.now(),lastFailureReason:sessionFailureReason(error)});
   }}
   throw error;
  }
 });
}

/** Ownership was deliberately relinquished: non-campaign WLANs must keep direct access. */
export async function releaseTimedGuest(key:string,expected:CampaignGuestSession):Promise<void>{
 await withGuestLease(key,async check=>{
  const row=await prisma.systemSetting.findUnique({where:{key}});if(!row)return;
  const current=parseGuestSession(row.value);
  if(sessionKey(current)!==key||current.campaignId!==expected.campaignId||current.wlanId!==expected.wlanId||current.ssid!==expected.ssid||current.authorizedAt!==expected.authorizedAt||current.expiresAt!==expected.expiresAt||current.state!==expected.state)return;
  await check();await saveGuestSession(key,{...current,state:'released'});
 });
}

/** Native UniFi guest grants are per site/MAC and can survive roaming to another campaign. */
export async function retargetExemptSession(key:string,expected:CampaignGuestSession,target:CampaignSessionScope,readLive:(confirmOnAp?:boolean)=>Promise<Record<string,unknown>>):Promise<CampaignGuestSession|null>{
 return withGuestLease(key,async check=>{
  const row=await prisma.systemSetting.findUnique({where:{key}});if(!row||sessionKey(target)!==key)return null;
  const current=parseGuestSession(row.value);
  if(current.accessMode!=='exempt'||current.state==='revoked'||current.campaignId!==expected.campaignId||current.wlanId!==expected.wlanId||current.authorizedAt!==expected.authorizedAt||current.expiresAt!==expected.expiresAt||current.state!==expected.state||await readDeviceExemption(current))return null;
  await readLive();const value:CampaignGuestSession={...current,...target,state:'pending',expiresAt:0};await check();await saveGuestSession(key,value);return value;
 });
}

export async function isGuestResetRequired(scope:Pick<CampaignSessionScope,'connectionId'|'site'|'mac'>):Promise<boolean>{const row=await prisma.systemSetting.findUnique({where:{key:sessionKey(scope)}});return row?parseGuestSession(row.value).resetRequired===true:false;}
