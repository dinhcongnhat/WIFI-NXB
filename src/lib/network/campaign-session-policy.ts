import {CampaignHotspotError,normalizeMac,validMac} from './campaign-hotspot-policy';
export const DEFAULT_SESSION_MINUTES=240;
export const SESSION_PREFIX='campaignHotspot:session:';
export const SESSION_POLICY_PREFIX='campaignHotspot:sessionPolicy:';
/** `twice`: Reset at 00:59 and 13:30 (default, original behaviour). `nightly`: only at 00:59. */
export type WorkResetMode='twice'|'nightly';
export interface CampaignSessionPolicy {version:1;sessionMinutes:number;workSessionEnabled:boolean;workSessionEnabledAt?:number;workResetMode?:WorkResetMode}
export function validateSessionMinutes(value:unknown):number {
 if(typeof value!=='number'||!Number.isInteger(value)||value<1||value>1440)throw new CampaignHotspotError('Thời hạn phiên phải là số nguyên từ 1 đến 1440 phút.',400);
 return value;
}
export function validateWorkSessionEnabled(value:unknown):boolean {
 if(typeof value!=='boolean')throw new CampaignHotspotError('Cấu hình Phiên làm việc phải là bật hoặc tắt.',400);
 return value;
}
export function validateWorkResetMode(value:unknown):WorkResetMode {
 if(value!=='twice'&&value!=='nightly')throw new CampaignHotspotError('Lịch Reset phải là 2 lần/ngày hoặc 1 lần/ngày.',400);
 return value;
}
export function sessionPolicyKey(campaignId:string):string {
 if(!/^[a-zA-Z\d_-]{1,100}$/.test(campaignId))throw new CampaignHotspotError('Chiến dịch không hợp lệ.',400);
 return SESSION_POLICY_PREFIX+campaignId;
}
export function readSessionPolicyConfig(value:unknown):CampaignSessionPolicy {
 if(value==null)return {version:1,sessionMinutes:DEFAULT_SESSION_MINUTES,workSessionEnabled:false};
 const p=value as Partial<CampaignSessionPolicy>;
 if(p.version!==1||(p.workSessionEnabled!==undefined&&typeof p.workSessionEnabled!=='boolean')||(p.workSessionEnabledAt!==undefined&&(!Number.isFinite(p.workSessionEnabledAt)||p.workSessionEnabledAt<0))||(p.workSessionEnabled===true&&p.workSessionEnabledAt===undefined)||(p.workResetMode!==undefined&&p.workResetMode!=='twice'&&p.workResetMode!=='nightly'))throw new CampaignHotspotError('Cấu hình thời hạn phiên không hợp lệ.',503);
 return {version:1,sessionMinutes:validateSessionMinutes(p.sessionMinutes),workSessionEnabled:p.workSessionEnabled??false,...(p.workSessionEnabledAt!==undefined?{workSessionEnabledAt:p.workSessionEnabledAt}:{}),...(p.workResetMode==='nightly'?{workResetMode:'nightly' as const}:{})};
}
export function readSessionPolicy(value:unknown):number {return readSessionPolicyConfig(value).sessionMinutes;}
// Asia/Ho_Chi_Minh is UTC+07:00 year-round. Afternoon is configurable; nightly remains 00:59 local.
const DAY=86400000;
function afternoonMinute():number {
 const value=process.env.UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE??'390';
 if(value!=='360'&&value!=='390'&&value!=='420')throw new CampaignHotspotError('Mốc Reset buổi chiều không hợp lệ.',503);
 return Number(value);
}
export function workSessionResetTimes():string[]{const local=afternoonMinute()+420;return ['00:59',`${String(Math.floor(local/60)).padStart(2,'0')}:${String(local%60).padStart(2,'0')}`];}
export function previousWorkSessionBoundary(now:number):number {
 const day=Math.floor(now/DAY)*DAY,afternoon=day+afternoonMinute()*60000;
 return now>=day+1079*60000?day+1079*60000:now>=afternoon?afternoon:day-DAY+1079*60000;
}
/** Original rollout baseline is an immutable fence, independent of later schedule changes. */
export function originalWorkSessionBoundary(now:number):number {
 const day=Math.floor(now/DAY)*DAY;
 return now>=day+1079*60000?day+1079*60000:now>=day+360*60000?day+360*60000:day-DAY+1079*60000;
}
export function validStoredWorkBoundary(boundary:number):boolean {
 return Number.isFinite(boundary)&&[360,390,420,1079].includes((boundary%DAY)/60000);
}
export function rollingWorkResetEnabled():boolean{return process.env.UNIFI_WORK_RESET_ROLLING_ENABLED==='true';}
export function workResetDrainEnabled():boolean{return rollingWorkResetEnabled()&&process.env.UNIFI_WORK_RESET_DRAIN_ENABLED==='true';}
export function nightlyWorkResetEnabled():boolean{return process.env.UNIFI_WORK_RESET_NIGHTLY_ENABLED==='true';}
export function nightlyWorkResetStartedAt():number {
 const started=Date.parse(process.env.UNIFI_WORK_RESET_NIGHTLY_STARTED_AT??'');
 if(!Number.isFinite(started)||started>Date.now())throw new CampaignHotspotError('Chưa có mốc triển khai Reset 00:59.',503);
 return started;
}
export function previousNightlyWorkBoundary(now:number):number {const cutoff=Math.floor(now/DAY)*DAY+1079*60000;return now>=cutoff?cutoff:cutoff-DAY;}
export function nextNightlyWorkBoundary(now:number):number {return previousNightlyWorkBoundary(now)+DAY;}
export function nightlyWorkSweepDue(boundary:number):boolean{return nightlyWorkResetEnabled()&&boundary===previousNightlyWorkBoundary(boundary)&&boundary>=nightlyWorkResetStartedAt();}
export const WORK_ACCESS_LEASE_MS=24*60*60000;
export function workAccessLease(campaignEnd:number,now=Date.now()):number{return Math.min(campaignEnd,now+WORK_ACCESS_LEASE_MS,nightlyWorkResetEnabled()?(nightlyWorkResetStartedAt(),nextNightlyWorkBoundary(now)):Infinity);}
export const WORK_RESET_NATIVE_GRACE_MS=180000;
/** Stable per-device slots, independent of DHCP addresses and AP roaming. */
export function workResetOffset(mac:string):number {
 const canonical=normalizeMac(mac);if(!validMac(canonical))throw new CampaignHotspotError('MAC lịch Reset không hợp lệ.',503);
 let hash=2166136261;for(const c of canonical)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
 return 120000+(hash%40)*30000;
}
export function nextWorkSessionBoundary(now:number,mac?:string):number {
 const day=Math.floor(now/DAY)*DAY;
 const afternoon=afternoonMinute()*60000;
 const base=now<day+afternoon?day+afternoon:now<day+1079*60000?day+1079*60000:day+DAY+afternoon;
 return base+(mac&&rollingWorkResetEnabled()?workResetOffset(mac):0);
}
export interface WorkResetSchedule {authorizedAt:number;expiresAt:number;accessMode?:'exempt';mac?:string;workResetAt?:number;workResetQueueVersion?:1}
export function workSessionDeadline(session:WorkResetSchedule,policy:CampaignSessionPolicy):number {
 // Once-a-day Reset: only the 00:59 boundary applies; there is no 13:30 cut.
 if(policy.workSessionEnabled&&policy.workResetMode==='nightly'&&session.accessMode!=='exempt')return Math.min(session.expiresAt,nextNightlyWorkBoundary(Math.max(session.authorizedAt,policy.workSessionEnabledAt!)));
 if(nightlyWorkResetEnabled()&&policy.workSessionEnabled&&session.accessMode!=='exempt'){const night=nextNightlyWorkBoundary(Math.max(session.authorizedAt,policy.workSessionEnabledAt!,nightlyWorkResetStartedAt()));if(session.workResetQueueVersion===1)return Math.min(session.expiresAt,night);return Math.min(session.expiresAt,night,nextWorkSessionBoundary(Math.max(session.authorizedAt,policy.workSessionEnabledAt!),session.mac));}
 if(session.workResetQueueVersion===1)return session.expiresAt;
 return policy.workSessionEnabled&&session.accessMode!=='exempt'?Math.min(session.expiresAt,nextWorkSessionBoundary(Math.max(session.authorizedAt,policy.workSessionEnabledAt!),session.mac)):session.expiresAt;
}
/** Native access outlives the planned disconnect briefly so minute precision
 * does not cut a whole cohort before its individual durable job starts. */
export function nativeWorkSessionDeadline(session:{workResetAt?:number;workResetQueueVersion?:1},deadline:number,campaignEnd=Infinity):number {
 return Math.min(campaignEnd,nightlyWorkResetEnabled()&&session.workResetAt!==undefined?(nightlyWorkResetStartedAt(),nextNightlyWorkBoundary(Date.now())):Infinity,deadline+(session.workResetQueueVersion!==1&&rollingWorkResetEnabled()&&session.workResetAt===deadline?WORK_RESET_NATIVE_GRACE_MS:0));
}
export function needsRollingWorkAdoption(session:WorkResetSchedule&{state:string;resetRequired?:boolean;workResetNativeReady?:boolean;nativeExpiresAt?:number},policy:CampaignSessionPolicy,now=Date.now()):boolean {
 if(!rollingWorkResetEnabled()||!policy.workSessionEnabled||session.accessMode||session.resetRequired||session.state!=='active'||session.expiresAt<=now||!session.mac)return false;
 if(nightlyWorkResetEnabled()&&session.expiresAt>workSessionDeadline(session,policy))return true;
 if(workResetDrainEnabled()){if(session.workResetQueueVersion!==1)return session.workResetAt!==undefined||session.expiresAt===nextWorkSessionBoundary(Math.max(session.authorizedAt,policy.workSessionEnabledAt!));return session.workResetNativeReady!==true||Math.min(session.expiresAt,session.nativeExpiresAt??0)<=now+30*60000;}
 if(session.workResetAt!==undefined)return session.workResetNativeReady!==true;
 return session.expiresAt===nextWorkSessionBoundary(Math.max(session.authorizedAt,policy.workSessionEnabledAt!));
}

/** Reserve the controller request timeout before rounding its relative minute API down. */
export const NATIVE_GRANT_BUDGET_MS=15000;
export function nativeGrantMinutes(deadline:number,now:number):number {
 return Math.max(0,Math.floor((deadline-now-NATIVE_GRANT_BUDGET_MS)/60000));
}
/** A native timeout may end early, but must never extend the Portal deadline. */
export function hasWorkSessionNativeCap(session:{nativeExpiresAt?:number;workResetAt?:number;workResetQueueVersion?:1},deadline:number):boolean {
 return session.nativeExpiresAt!==undefined&&session.nativeExpiresAt>0&&session.nativeExpiresAt<=nativeWorkSessionDeadline(session,deadline);
}

/** Queue eligibility never shortens access for devices waiting for their turn. */
export function queuedWorkResetDue(session:WorkResetSchedule&{state:string;resetRequired?:boolean},policy:CampaignSessionPolicy,now=Date.now()):boolean {
 return session.workResetQueueVersion===1&&session.expiresAt>0&&policy.workSessionEnabled&&!session.accessMode&&!session.resetRequired&&['active','pending'].includes(session.state)&&session.workResetAt!==undefined&&session.workResetAt<=now&&!(nightlyWorkResetEnabled()&&session.workResetAt===previousNightlyWorkBoundary(session.workResetAt));
}
