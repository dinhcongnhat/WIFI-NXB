import {nativeWorkSessionDeadline} from './campaign-session-policy';
import {prisma} from '@/lib/prisma';
import {normalizeMac,normalizeSsid,validMac,CampaignHotspotError} from './campaign-hotspot-policy';
import {campaignResetEpoch,campaignResetKey} from './campaign-reset-policy';
import {readSessionPolicyConfig,sessionPolicyKey,workSessionDeadline,nativeGrantMinutes} from './campaign-session-policy';
import {parseGuestSession,saveGuestSession,sessionKey,withGuestLease,verifyNativeDeadline,assertNativeGrantBudget,type CampaignGuestSession,type SessionController} from './campaign-sessions';
import {readDeviceExemption} from './unifi-exempt-store';
import {assertManagedMeetingAdmission} from '@/lib/attendance/meeting-admission';
/** Constructed only from a pinned AP snapshot by the backend worker, never from a portal request. */
export interface VerifiedGuestAp {verified:true;checkedAt:number;connectionId:string;site:string;apMac:string;wlanId:string;ssid:string}
export type PrewarmResult={status:'queued';deadline:number}|{status:'pending'|'ineligible'};
export function prewarmGeneration(s:CampaignGuestSession):string{return JSON.stringify([s.campaignId,s.wlanId,s.authorizedAt,s.expiresAt,s.authorizationResetEpoch??'',s.ssid]);}
/** The consent belongs to this MAC on the whole WLAN. Native API delivery may precede association. */
export async function prewarmTimedGuest(expected:CampaignGuestSession,target:VerifiedGuestAp,client:SessionController,campaignEnd:Date):Promise<PrewarmResult>{
 const eligible=(s:CampaignGuestSession)=>s.state==='active'&&!s.resetRequired&&!s.accessMode&&s.expiresAt>Date.now()&&prewarmGeneration(s)===prewarmGeneration(expected)&&s.connectionId===expected.connectionId&&s.site===expected.site&&s.mac===expected.mac;
 if(target.verified!==true||!validMac(normalizeMac(target.apMac))||!Number.isFinite(target.checkedAt)||target.checkedAt>Date.now()+5000||Date.now()-target.checkedAt>45000||target.connectionId!==expected.connectionId||target.site!==expected.site||target.wlanId!==expected.wlanId||normalizeSsid(target.ssid)!==normalizeSsid(expected.ssid))return {status:'ineligible'};
 const key=sessionKey(expected),first=await prisma.systemSetting.findUnique({where:{key}});if(!first||!eligible(parseGuestSession(first.value)))return {status:'ineligible'};
 return withGuestLease(key,async check=>{
  const record=await prisma.systemSetting.findUnique({where:{key}});if(!record)return {status:'ineligible'} as const;
  const current=parseGuestSession(record.value);if(!eligible(current)||Date.now()-target.checkedAt>45000)return {status:'ineligible'} as const;
  if(await readDeviceExemption(current))return {status:'ineligible'} as const;
  // Meeting grants are prewarmed only for a still-admitted device on a target AP of the live meeting (F-8339141fbf).
  if(current.campaignId.startsWith('meeting_')&&!await assertManagedMeetingAdmission({campaignId:current.campaignId,site:current.site,ssid:current.ssid,mac:current.mac,apMac:target.apMac}).catch(()=>false))return {status:'ineligible'} as const;
  const policy=readSessionPolicyConfig((await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(current.campaignId)}}))?.value);
  const deadline=Math.min(current.expiresAt,workSessionDeadline(current,policy),campaignEnd.getTime());if(!Number.isFinite(deadline)||nativeGrantMinutes(nativeWorkSessionDeadline(current,deadline,campaignEnd.getTime()),Date.now())<1)return {status:'ineligible'} as const;
  const epoch=await campaignResetEpoch(prisma,current.campaignId,current.mac),reset=await prisma.systemSetting.findUnique({where:{key:campaignResetKey(current.campaignId)}});
  if((current.authorizationResetEpoch&&current.authorizationResetEpoch!==epoch)||(reset&&(!Number.isFinite((reset.value as any)?.resetAt)||(reset.value as any).resetAt>=current.authorizedAt)))return {status:'ineligible'} as const;
  const sameEpoch=async()=>Date.now()<deadline&&await campaignResetEpoch(prisma,current.campaignId,current.mac)===epoch&&Date.now()<deadline;
  await check();if(!await sameEpoch())return {status:'ineligible'} as const;
  const sent=Date.now(),minutes=nativeGrantMinutes(nativeWorkSessionDeadline(current,deadline,campaignEnd.getTime()),sent);if(minutes<1)return {status:'ineligible'} as const;
  let accepted=false;
  try{accepted=await client.authorizeGuest(current.mac,minutes,target.apMac);}catch{accepted=false;}
  await assertNativeGrantBudget(client,current,sent,check);
  if(!await sameEpoch()){await check();await client.unauthorizeGuest(current.mac);return {status:'ineligible'} as const;}
  if(!accepted)return {status:'pending'} as const;
  await verifyNativeDeadline(client,current,deadline,check);
  const response=await client.siteRequest('stat/guest') as {data?:Array<Record<string,unknown>>};
  const grants=Array.isArray(response?.data)?response.data.filter(g=>normalizeMac(g.mac)===current.mac&&g.expired===false):[];
  if(grants.length!==1||typeof grants[0].end!=='number'||!Number.isFinite(grants[0].end)||grants[0].end*1000<=Date.now())return {status:'pending'} as const;
  if(grants[0].end*1000>nativeWorkSessionDeadline(current,deadline,campaignEnd.getTime())){await check();await client.unauthorizeGuest(current.mac);throw new CampaignHotspotError('UniFi cấp quyền vượt thời hạn portal.',502);}
  await check();if(!await sameEpoch()){await client.unauthorizeGuest(current.mac);return {status:'ineligible'} as const;}
  await saveGuestSession(key,{...current,nativeAuthorizedAt:sent,nativeExpiresAt:grants[0].end*1000});
  // Queued is an API acknowledgement, not proof that the AP has applied the cache yet.
  return {status:'queued',deadline} as const;
 }).catch(error=>{if(error instanceof CampaignHotspotError&&error.status===409)return {status:'pending'} as const;throw error;});
}
