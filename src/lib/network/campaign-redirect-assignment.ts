import type {Prisma} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {selectCampaignRedirect,validateCampaignRedirectPolicy} from '@/lib/campaign-redirect-policy';
import {normalizeRedirectUrl} from '@/lib/redirect-url';
import {sessionKey,withGuestLease,type CampaignGuestSession} from './campaign-sessions';
/** Called only after native/AP grant proof, while the caller still holds the guest lease. */
export async function assignCampaignSessionRedirect(session:CampaignGuestSession,rawPolicy:unknown,fallback:string,check:()=>Promise<void>):Promise<string>{
 const assigned=normalizeRedirectUrl(session.redirectUrl);if(assigned)return assigned;
 const policy=validateCampaignRedirectPolicy(rawPolicy);if(!policy)return fallback;
 const key=`campaignRedirect:v1:${session.campaignId}:${session.mac.toLowerCase().replace(/-/g,':')}`;
 return withGuestLease(key,async redirectCheck=>{
  const row=await prisma.systemSetting.findUnique({where:{key}});
  const prior=row?.value as {count?:number;consent?:string;url?:string}|undefined;
  const consent=JSON.stringify([sessionKey(session),session.authorizedAt,session.authorizationResetEpoch||'']);
  if(prior?.consent===consent&&normalizeRedirectUrl(prior.url))return prior.url!;
  const count=Number.isSafeInteger(prior?.count)&&prior!.count!>=0?prior!.count!:0;
  const url=selectCampaignRedirect(policy,count,new Date(session.authorizedAt),fallback);
  const cursor={count:count+1,consent,url};const value={...session,redirectUrl:url} as Prisma.InputJsonValue;
  await check();await redirectCheck();
  // Commit the counter and destination together: a crash cannot consume a slot
  // without a durable session assignment, or assign another URL on the retry.
  await prisma.$transaction([
   prisma.systemSetting.upsert({where:{key},create:{key,value:cursor},update:{value:cursor}}),
   prisma.systemSetting.upsert({where:{key:sessionKey(session)},create:{key:sessionKey(session),value},update:{value}}),
  ]);
  return url;
 });
}
