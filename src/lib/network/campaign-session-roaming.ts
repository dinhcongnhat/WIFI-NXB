import {assertManagedMeetingAdmission} from '@/lib/attendance/meeting-admission';
import {nativeWorkSessionDeadline} from './campaign-session-policy';
import {prisma} from '@/lib/prisma';
import {normalizeSsid} from './campaign-hotspot-policy';
import {CampaignHotspotError,GuestClientPendingError,normalizeMac,validGuestClient,type GuestContext} from './campaign-hotspot-policy';
import {campaignResetEpoch,campaignResetKey} from './campaign-reset-policy';
import {hasWorkSessionNativeCap,nativeGrantMinutes,NATIVE_GRANT_BUDGET_MS,readSessionPolicyConfig,sessionPolicyKey,workSessionDeadline} from './campaign-session-policy';
import {parseGuestSession,saveGuestSession,sessionKey,withGuestLease,verifyNativeDeadline,assertNativeGrantBudget,type CampaignGuestSession,type CampaignSessionScope,type SessionController} from './campaign-sessions';
import {isMeetingCampaignId} from '@/lib/attendance/meeting-campaign';
import {readMeetingSettings} from '@/lib/attendance/meeting-settings';
import {meetingAttendanceComplete} from '@/lib/attendance/meeting-access-policy';

type RoamingSession=CampaignGuestSession & {roamingPending?:boolean;roamingResetEpoch?:string};
export type ResumeGuestResult='ineligible'|'authorized'|'pending';

/** Resume prior consent on this exact WLAN, never create a new session or renew its deadline. */
export async function resumeTimedGuest(scope:CampaignSessionScope,client:SessionController,campaignEnd:Date,readLive:(confirmOnAp?:boolean)=>Promise<Record<string,unknown>>):Promise<ResumeGuestResult>{
 const key=sessionKey(scope);
 const eligible=(s:RoamingSession)=>sessionKey(s)===key&&s.state==='active'&&!s.resetRequired&&!s.accessMode&&s.campaignId===scope.campaignId&&s.wlanId===scope.wlanId&&normalizeSsid(s.ssid)===normalizeSsid(scope.ssid)&&s.expiresAt>Date.now();
 const initial=await prisma.systemSetting.findUnique({where:{key}});
 if(!initial||!eligible(parseGuestSession(initial.value)))return 'ineligible';
 return withGuestLease(key,async check=>{
  const row=await prisma.systemSetting.findUnique({where:{key}});
  if(!row)return 'ineligible';
  const prior=parseGuestSession(row.value) as RoamingSession;
  if(!eligible(prior))return 'ineligible';
  if(prior.roamingPending!==undefined&&typeof prior.roamingPending!=='boolean')throw new CampaignHotspotError('Dữ liệu khôi phục phiên WiFi không hợp lệ.',503);
  if(isMeetingCampaignId(prior.campaignId)){
   const meetingId=prior.campaignId.slice('meeting_'.length),settings=await readMeetingSettings(prisma,meetingId);
   const registration=await prisma.attendanceRegistration.findFirst({where:{sessionId:meetingId,primaryMac:normalizeMac(scope.mac)},select:{status:true}});
   if(!settings.manageRoomWifi||!settings.attendanceEnabled||!meetingAttendanceComplete(registration?.status)){
    await check();
    const revoked=await client.unauthorizeGuest(scope.mac);
    if(revoked){
     await check();
     await saveGuestSession(key,{...prior,state:'revoked',expiresAt:0,resetRequired:true,authorizationPendingUntil:0,roamingPending:false} as RoamingSession);
     await client.kickClient(scope.mac).catch(()=>false);
    }
    return 'ineligible';
   }
   // Live meeting, target AP and admission, exactly as the first grant checked them (F-0ddc88d133).
   if(!await assertManagedMeetingAdmission({campaignId:prior.campaignId,site:scope.site,ssid:scope.ssid,mac:scope.mac,apMac:scope.apMac}).catch(()=>false))return 'ineligible';
  }
  const policy=readSessionPolicyConfig((await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(scope.campaignId)}}))?.value);
  const deadline=Math.min(workSessionDeadline(prior,policy),campaignEnd.getTime());
  if(!Number.isFinite(deadline)||deadline<=Date.now())return 'ineligible';
  const epoch=await campaignResetEpoch(prisma,scope.campaignId,scope.mac);
  if(prior.roamingResetEpoch!==undefined&&prior.roamingResetEpoch!==epoch)return 'ineligible';
  const reset=await prisma.systemSetting.findUnique({where:{key:campaignResetKey(scope.campaignId)}});
  if(reset&&(!Number.isFinite((reset.value as any)?.resetAt)||(reset.value as any).resetAt>=prior.authorizedAt))return 'ineligible';
  const current=validGuestClient({mac:scope.mac,ssid:scope.ssid,apMac:scope.apMac,unifiSite:scope.site},[await readLive(true)],scope.site);
  if(!(current.wlanconf_id??current.wlan_id))throw new GuestClientPendingError();
  if((current.wlanconf_id??current.wlan_id)!==scope.wlanId)throw new CampaignHotspotError('Kết nối WiFi không khớp phiên đã xác thực.');
  const stillCurrent=async()=>Date.now()<deadline&&await campaignResetEpoch(prisma,scope.campaignId,scope.mac)===epoch&&Date.now()<deadline;
  const value:RoamingSession={...prior,apMac:normalizeMac(scope.apMac),expiresAt:deadline,roamingResetEpoch:epoch};
  const invalidate=async():Promise<ResumeGuestResult>=>{
   await check();await saveGuestSession(key,{...value,state:'pending',expiresAt:0,resetRequired:true,roamingPending:false,authorizationPendingUntil:0} as RoamingSession);
   await client.unauthorizeGuest(scope.mac);return 'ineligible';
  };
  if(!await stillCurrent())return invalidate();
  if(current.authorized===true&&(!policy.workSessionEnabled||hasWorkSessionNativeCap(prior,deadline))){
   await verifyNativeDeadline(client,value,deadline,check);await check();await saveGuestSession(key,{...value,roamingPending:false,authorizationPendingUntil:0} as RoamingSession);
   return await stillCurrent()?'authorized':invalidate();
  }
  if(prior.roamingPending&&normalizeMac(prior.apMac)===normalizeMac(scope.apMac)&&(prior.authorizationPendingUntil??0)>Date.now())return 'pending';
  const grantedAt=Date.now(),minutes=nativeGrantMinutes(nativeWorkSessionDeadline(prior,deadline,campaignEnd.getTime()),grantedAt);
  if(minutes<1||!await stillCurrent())return 'ineligible';
  let pending:RoamingSession={...value,roamingPending:true,authorizationPendingUntil:Math.min(deadline,grantedAt+15000)};
  await check();await saveGuestSession(key,pending); // persist retry intent before an ambiguous controller call
  let accepted=false,nativeExpiresAt=0,nativeAuthorizedAt=0;
  try{
   await check();
   if(await stillCurrent()){
    const sentAt=Date.now(),remainingMinutes=nativeGrantMinutes(nativeWorkSessionDeadline(prior,deadline,campaignEnd.getTime()),sentAt);
    if(remainingMinutes>0){nativeAuthorizedAt=sentAt;nativeExpiresAt=sentAt+NATIVE_GRANT_BUDGET_MS+remainingMinutes*60000;accepted=await client.authorizeGuest(scope.mac,remainingMinutes,value.apMac);if(accepted)await assertNativeGrantBudget(client,value,sentAt,check);}
   }
  }catch(error){accepted=false;if(error instanceof CampaignHotspotError&&error.status===503)throw error;}
  if(!await stillCurrent())return invalidate();
  if(!accepted)return 'pending';
  // An attempted timeout is not proof that the native deadline was accepted.
  pending={...pending,nativeExpiresAt,nativeAuthorizedAt};
  await check();await saveGuestSession(key,pending);
  let confirmed=false;
  try{const fresh=validGuestClient({mac:scope.mac,ssid:scope.ssid,apMac:scope.apMac,unifiSite:scope.site},[await readLive(true)],scope.site);confirmed=fresh.authorized===true&&(fresh.wlanconf_id??fresh.wlan_id)===scope.wlanId;}catch(error){if(error instanceof CampaignHotspotError&&error.status!==409&&error.status<500)throw error;}
  if(!await stillCurrent())return invalidate();
  if(!confirmed)return 'pending';
  await verifyNativeDeadline(client,value,deadline,check);
  await check();await saveGuestSession(key,{...pending,roamingPending:false,authorizationPendingUntil:0} as RoamingSession);
  return await stillCurrent()?'authorized':invalidate();
 }).catch(error=>{
  if(error instanceof CampaignHotspotError&&error.status===409)return 'pending' as const;
  throw error;
 });
}

/** Callback fast path: only an existing active ledger can bypass rendering the portal. */
export async function resumeUnifiPortal(context:GuestContext):Promise<string|null>{
 const {resolveConnection}=await import('./connections');
 const connection=await resolveConnection('UNIFI');
 const row=await prisma.systemSetting.findUnique({where:{key:sessionKey({connectionId:connection.id,site:context.unifiSite,mac:context.mac})}});
 if(!row)return null;
 const prior=parseGuestSession(row.value);
 if(prior.state!=='active'||prior.resetRequired||prior.accessMode||prior.expiresAt<=Date.now()||normalizeSsid(prior.ssid)!==normalizeSsid(context.ssid))return null;
 const {inspectUnifiPortal}=await import('./campaign-hotspot');
 const {readUnifiPortalAssociation}=await import('./unifi-portal-association');
 const {normalizeRedirectUrl,resolvePortalFallbackUrl}=await import('@/lib/redirect-url');
 const live=await inspectUnifiPortal(context);
 const scope={campaignId:live.campaign.id,connectionId:live.connectionId,site:context.unifiSite,wlanId:live.wlan._id,ssid:context.ssid,mac:context.mac,apMac:context.apMac};
 const result=await resumeTimedGuest(scope,live.client,new Date(live.campaign.endTime),confirm=>readUnifiPortalAssociation(live.client,live.connectionId,context,live.wlan._id,undefined,confirm));
 return result==='authorized'?normalizeRedirectUrl((live.campaign as {redirectUrl?:string}).redirectUrl)||resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL):null;
}
