import {hasMeetingGuestAdmission} from '@/lib/attendance/meeting-guests';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {authorizeTimedGuest,CampaignGuestSession,CampaignSessionScope,parseGuestSession,sessionKey,SessionController,withGuestLease} from './campaign-sessions';
import {CampaignHotspotError,normalizeMac,normalizeSsid} from './campaign-hotspot-policy';
import {previousWorkSessionBoundary} from './campaign-session-policy';
import {ownedGuestPulseBlocking,pulseUniFiGuest,readBlockingGuestPulses} from './unifi-guest-pulse';
import {assertPortalOriginReady} from './portal-origin-readiness';
import {readUnifiPortalAssociation} from './unifi-portal-association';
const activityKey=(s:Pick<CampaignSessionScope,'connectionId'|'site'|'mac'>)=>'portal:activity:'+s.connectionId+':'+s.site+':'+normalizeMac(s.mac);
/** Actual Portal requests, not OS CAPPORT polls, suppress disruptive recovery. */
export async function markPortalActivity(scope:Pick<CampaignSessionScope,'connectionId'|'site'|'mac'>):Promise<void>{
 if(process.env.UNIFI_WORK_RESET_DRAIN_ENABLED!=='true')return;
 await redis.set(activityKey(scope),String(Date.now()),'EX',300);
}
/** A durable consent may outlive the browser's bounded wait. Never invent consent. */
/** Only redelivers a consent whose pre-native checks passed (a failed check zeroes the intent in
 * authorizeTimedGuest), and re-checks the campaign before the native grant (F-841a667ac2). */
export async function recoverPendingPortalGrant(session:CampaignGuestSession,client:SessionController,end:Date,readLive:(confirm?:boolean)=>Promise<Record<string,unknown>>):Promise<boolean>{
 if(process.env.UNIFI_WORK_RESET_DRAIN_ENABLED!=='true'||session.state!=='pending'||session.resetRequired||session.accessMode||session.expiresAt<=Date.now()||!session.authorizationPendingUntil||session.authorizationResetEpoch===undefined)return false;
 const key='portal:grant-recovery:'+sessionKey(session);
 if(await redis.set(key,'1','EX',30,'NX')!=='OK')return false;
 const campaignLive=async()=>{
  if(session.campaignId.startsWith('meeting_'))return;// meeting admission is re-checked by authorizeTimedGuest
  const c=await prisma.campaign.findUnique({where:{id:session.campaignId},select:{active:true,endTime:true,ssid:true,wlanConfId:true}});
  if(!c||!c.active||new Date(c.endTime).getTime()<=Date.now()||normalizeSsid(c.ssid)!==normalizeSsid(session.ssid)||c.wlanConfId&&c.wlanConfId!==session.wlanId)throw new CampaignHotspotError('Portal policy changed',403);
 };
 await authorizeTimedGuest(session,client,end,readLive,false,session.authorizationResetEpoch,session,undefined,campaignLive);return true;
}
type PulseClient=Parameters<typeof pulseUniFiGuest>[0];
function awakeTraffic(station:Record<string,unknown>):station is Record<string,unknown>&{apRxBytes:number;apTrafficObservedAt:number}{
 return ![true,1,'true'].includes(station.blocked as any)&&![true,1,'true'].includes(station.is_blocked as any)&&Number.isSafeInteger(station.apRxBytes)&&Number(station.apRxBytes)>=0&&typeof station.apTrafficObservedAt==='number'&&station.apTrafficObservedAt<=Date.now()&&station.apTrafficObservedAt>=Date.now()-10000;
}
/** One reconnect per work period, only for a fresh, unconsented, denied radio.
 * Existing durable pulse recovery owns the unblock even across process restarts. */
export async function observePortalDiscovery(scope:CampaignSessionScope,station:Record<string,unknown>,client:PulseClient):Promise<'skipped'|'waiting'|'nudged'>{
 if(process.env.UNIFI_WORK_RESET_DRAIN_ENABLED!=='true'||!awakeTraffic(station)||station.apControlVerified!==true||station.authorized!==false||station.is_wired!==false||normalizeMac(station.mac)!==scope.mac||normalizeMac(station.ap_mac)!==scope.apMac||normalizeSsid(station.essid??station.ssid)!==scope.ssid||((station.wlanconf_id??station.wlan_id)&&(station.wlanconf_id??station.wlan_id)!==scope.wlanId))return 'skipped';
 // An attendance warning or an expired native lease must never trigger a
 // block/unblock discovery pulse for an already admitted meeting participant.
 if(scope.campaignId.startsWith('meeting_')){
  const id=scope.campaignId.slice('meeting_'.length);
  if(await prisma.attendanceRegistration.findFirst({where:{sessionId:id,primaryMac:scope.mac},select:{id:true}})||await hasMeetingGuestAdmission(id,scope.mac))return 'skipped';
 }
 return withGuestLease(sessionKey(scope),async check=>{
  if(scope.campaignId.startsWith('meeting_')){
   const id=scope.campaignId.slice('meeting_'.length);
   if(await prisma.attendanceRegistration.findFirst({where:{sessionId:id,primaryMac:scope.mac},select:{id:true}})||await hasMeetingGuestAdmission(id,scope.mac))return 'skipped';
  }

  const row=await prisma.systemSetting.findUnique({where:{key:sessionKey(scope)}});
  if(row){const s=parseGuestSession(row.value);if(['active','pending'].includes(s.state)&&s.expiresAt>Date.now()&&!s.resetRequired)return 'skipped';if(s.accessMode)return 'skipped';}
  if(await redis.get(activityKey(scope)))return 'waiting';
  if(await ownedGuestPulseBlocking(scope))return 'waiting';
  const pulses=await readBlockingGuestPulses(scope.connectionId,scope.site);if(pulses.some(p=>!p.association||normalizeMac(p.association.apMac)===scope.apMac))return 'waiting';
  const boundary=previousWorkSessionBoundary(Date.now()),key='portal:discovery-recovery:'+sessionKey(scope)+':'+boundary;
  const first=await redis.get(key);
  if(!first){await redis.set(key,JSON.stringify({at:Date.now(),rx:station.apRxBytes,ap:scope.apMac}),'EX',172800,'NX');return 'waiting';}
  if(first==='done')return 'waiting';
  let prior:{at:number;rx:number;ap:string};try{prior=JSON.parse(first);}catch{return 'waiting';}
  if(!prior||!Number.isFinite(prior.at)||!Number.isSafeInteger(prior.rx)||prior.ap!==scope.apMac||Date.now()-prior.at>120000||station.apRxBytes<prior.rx){await redis.set(key,JSON.stringify({at:Date.now(),rx:station.apRxBytes,ap:scope.apMac}),'EX',172800);return 'waiting';}
  if(Date.now()-prior.at<30000||station.apRxBytes<=prior.rx)return 'waiting';
  // A server outage is not a reason to disconnect its users.
  await assertPortalOriginReady();
  const fresh=await readUnifiPortalAssociation(client,scope.connectionId,{mac:scope.mac,ssid:scope.ssid,apMac:scope.apMac,unifiSite:scope.site},scope.wlanId,undefined,true);
  if(!awakeTraffic(fresh)||fresh.apControlVerified!==true||fresh.authorized!==false||normalizeMac(fresh.ap_mac)!==scope.apMac||fresh.apRxBytes<station.apRxBytes)return 'skipped';
  await check();
  // Per-MAC leases do not serialize two clients on one AP. Reserve across workers.
  if(await redis.set('portal:discovery-ap:'+scope.connectionId+':'+scope.site+':'+scope.apMac,'1','EX',20,'NX')!=='OK')return 'waiting';
  // Consume before the side effect: a crash cannot repeat an already issued nudge.
  await redis.set(key,'done','EX',172800);
  const nudged=await pulseUniFiGuest(client,{...scope,expiresAt:0,authorizedAt:0,resetQueuedAt:boundary,resetBoundaryAt:boundary},check,undefined,{holdMs:10000,deferRelease:true,association:{apMac:scope.apMac,uptime:null,observedAt:Date.now()}});
  if(nudged)await redis.set(key,'done','EX',172800);
  return nudged?'nudged':'waiting';
 });
}
