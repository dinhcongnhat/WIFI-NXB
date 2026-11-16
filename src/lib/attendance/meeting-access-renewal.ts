import {hasMeetingGuestAdmission} from './meeting-guests';
import {prisma} from '@/lib/prisma';
import {readEffectiveMeetingCampaigns} from './runtime';
import {isMeetingCampaignId} from './meeting-campaign';
import {readUnifiPortalAssociation} from '@/lib/network/unifi-portal-association';
import {normalizeMac,validGuestClient} from '@/lib/network/campaign-hotspot-policy';
import {campaignResetEpoch,campaignResetKey} from '@/lib/network/campaign-reset-policy';
import {nativeGrantMinutes,SESSION_PREFIX} from '@/lib/network/campaign-session-policy';
import {readDeviceExemption} from '@/lib/network/unifi-exempt-store';
import {parseGuestSession,sessionKey,withGuestLease,saveGuestSession,assertNativeGrantBudget,verifyNativeDeadline,type CampaignGuestSession,type SessionController} from '@/lib/network/campaign-sessions';

const MINUTE=60000;
const cursors=new Map<string,number>();
const generation=(s:CampaignGuestSession)=>JSON.stringify([s.campaignId,s.connectionId,s.site,s.mac,s.wlanId,s.ssid,s.authorizedAt,s.expiresAt,s.authorizationResetEpoch]);
const due=(s:CampaignGuestSession)=>isMeetingCampaignId(s.campaignId)&&s.state==='active'&&!s.resetRequired&&!s.accessMode&&!s.relativeGrantPending&&s.authorizedAt>0&&s.authorizedAt<=Date.now()&&(s.nativeExpiresAt??s.expiresAt)<Date.now()+30*MINUTE;
function rows(value:unknown):Record<string,unknown>[] {
 const data=(value as {data?:unknown})?.data;
 if(!Array.isArray(data)||data.some(r=>!r||typeof r!=='object'))throw Error('Invalid native meeting lease readback');
 return data;
}

/** Extend only existing meeting consent. AP enforcement and native deadline must both be observed. */
export async function runMeetingAccessRenewalTick(input:{connectionId:string;site:string;client:SessionController;assertLease?:()=>Promise<void>}):Promise<{considered:number;renewed:number;failed:number}>{
 const {connectionId,site,client}=input,result={considered:0,renewed:0,failed:0};
 const records=await prisma.systemSetting.findMany({where:{key:{startsWith:SESSION_PREFIX+connectionId+':'+site+':'},value:{path:['state'],equals:'active'}}});
 const allCandidates=records.flatMap(row=>{try{const s=parseGuestSession(row.value);return row.key===sessionKey(s)&&s.connectionId===connectionId&&s.site===site&&due(s)?[s]:[];}catch{return [];}}).sort((a,b)=>a.mac.localeCompare(b.mac));
 const stations=allCandidates.length?rows(await client.siteRequest('stat/sta')):[];
 const candidates=allCandidates.filter(candidate=>stations.some(station=>normalizeMac(station.mac)===candidate.mac&&station.is_wired===false&&String(station.essid??station.ssid??'').trim()===candidate.ssid&&(!(station.wlanconf_id??station.wlan_id)||(station.wlanconf_id??station.wlan_id)===candidate.wlanId)));
 const cursorKey=connectionId+':'+site,start=(cursors.get(cursorKey)??0)%Math.max(1,candidates.length);
 const page=[...candidates.slice(start),...candidates.slice(0,start)].slice(0,4);
 cursors.set(cursorKey,start+page.length);
 for(const expected of page){
  result.considered++;
  try{
   const renewed=await withGuestLease(sessionKey(expected),async check=>{
    const fence=async()=>{await input.assertLease?.();await check();};
    const key=sessionKey(expected),row=await prisma.systemSetting.findUnique({where:{key}});
    if(!row)return false;
    const current=parseGuestSession(row.value);
    if(!due(current)||generation(current)!==generation(expected)||await readDeviceExemption(current))return false;
    const meetingId=current.campaignId.slice('meeting_'.length);
    const permitted=async()=>!!(await prisma.attendanceRegistration.findFirst({where:{sessionId:meetingId,primaryMac:current.mac},select:{id:true}}))||await hasMeetingGuestAdmission(meetingId,current.mac);
    const meeting=async()=>{
     const matches=(await readEffectiveMeetingCampaigns(prisma,new Date(),{ssid:current.ssid,unifiSite:site})).filter(c=>c.id===current.campaignId&&c.meetingSessionId===meetingId&&c.unifiSite===site&&c.ssid===current.ssid&&(!c.wlanConfId||c.wlanConfId===current.wlanId));
     return matches.length===1?matches[0]:null;
    };
    const active=await meeting();if(!active||!await permitted())return false;
    const end=new Date(active.endTime).getTime(),deadline=Math.min(Date.now()+240*MINUTE,end);
    if(!Number.isFinite(deadline)||deadline<=current.expiresAt||nativeGrantMinutes(deadline,Date.now())<1)return false;
    const epoch=await campaignResetEpoch(prisma,current.campaignId,current.mac);
    // Old rows lacking the consent epoch cannot prove they survived the latest reset.
    if(current.authorizationResetEpoch===undefined||current.authorizationResetEpoch!==epoch)return false;
    const reset=await prisma.systemSetting.findUnique({where:{key:campaignResetKey(current.campaignId)}});
    if(reset&&(!Number.isFinite((reset.value as any)?.resetAt)||(reset.value as any).resetAt>=current.authorizedAt))return false;
    const unchanged=async()=>{
     if(Date.now()>=deadline||await campaignResetEpoch(prisma,current.campaignId,current.mac)!==epoch)return false;
     const live=await meeting();return !!live&&new Date(live.endTime).getTime()>=deadline&&await permitted();
    };
    const blocked=async()=>rows(await client.siteRequest('stat/alluser')).some(r=>normalizeMac(r.mac)===current.mac&&r.blocked===true);
    const forwarding=async(apMac:string,requireAuthorized=true)=>{
     const context={mac:current.mac,ssid:current.ssid,apMac,unifiSite:site};
     // Follow a same-WLAN roam only when the association helper obtains fresh AP proof.
     const live=await readUnifiPortalAssociation(client,connectionId,context,current.wlanId,undefined,true,true);
     const actualAp=normalizeMac(live.ap_mac??live.apMac);
     const observed=validGuestClient({...context,apMac:actualAp},[live],site);
     return (!requireAuthorized||observed.authorized===true)&&(observed.wlanconf_id??observed.wlan_id)===current.wlanId?actualAp:null;
    };
    if(await blocked())return false;
    const targetAp=await forwarding(current.apMac,false);if(!targetAp)return false;
    await fence();if(!await unchanged())return false;
    const sent=Date.now(),minutes=nativeGrantMinutes(deadline,sent);if(minutes<1)return false;
    try{await client.authorizeGuest(current.mac,minutes,targetAp);}catch{/* Resolve ambiguous delivery through native and fresh AP readback below. */}
    await assertNativeGrantBudget(client,current,sent,fence);
    if(!await unchanged()){await fence();await client.unauthorizeGuest(current.mac);return false;}
    await verifyNativeDeadline(client,current,deadline,fence);
    const grants=rows(await client.siteRequest('stat/guest')).filter(g=>normalizeMac(g.mac)===current.mac&&g.expired===false);
    if(grants.length!==1||typeof grants[0].end!=='number'||!Number.isFinite(grants[0].end))return false;
    const nativeEnd=grants[0].end*1000;
    if(nativeEnd>deadline){await fence();await client.unauthorizeGuest(current.mac);return false;}
    if(nativeEnd<=current.expiresAt)return false;
    const confirmedAp=await forwarding(targetAp);if(!confirmedAp)return false;
    await fence();
    if(!await unchanged()||await blocked()){await client.unauthorizeGuest(current.mac);return false;}
    await saveGuestSession(key,{...current,apMac:confirmedAp,expiresAt:nativeEnd,nativeExpiresAt:nativeEnd,nativeAuthorizedAt:sent});
    // Match the existing session helpers' post-save reset fence.
    if(!await unchanged()){await fence();await client.unauthorizeGuest(current.mac);await saveGuestSession(key,{...current,state:'pending',expiresAt:0,resetRequired:true});return false;}
    return true;
   });
   if(renewed)result.renewed++;
  }catch{result.failed++;}
 }
 return result;
}
