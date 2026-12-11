import {NextRequest} from 'next/server';
import {prisma} from '@/lib/prisma';
import {readPortalSessionId} from '@/lib/attendance/runtime';
import {readPortalGrantStatus} from '@/lib/network/portal-grant-attempts';
import {portalGrantResponse} from '@/lib/network/portal-grant-response';
import {CampaignHotspotError} from '@/lib/network/campaign-hotspot-policy';
import {campaignResetEpoch} from '@/lib/network/campaign-reset-policy';
import {portalConnectionFailure} from '@/lib/network/portal-connection-pending';
import { withSourceRateLimit } from '@/lib/request-rate-limit';
export const dynamic='force-dynamic';
/** No attempt identifier means no consent and no work is created by this endpoint. */
async function handleGET(req:NextRequest){
 const params=new URL(req.url).searchParams,id=params.get('attemptId');
 if(!id||id.length>100)return portalConnectionFailure(req,400);
 const signed=readPortalSessionId(params.get('portalSessionId')||params.get('sessionId')||req.headers.get('x-portal-session'));
 if(!signed?.unifiSite)return portalConnectionFailure(req,403);
 try{
  // The signed context must match the accepted row. Only the worker may grant;
  // polling never re-runs policy, DHCP, consent admission or AP mutations.
  const row=await readPortalGrantStatus(prisma,id,signed);
  // A ready row is historical evidence. A reset must still fence its redirect.
  if(await campaignResetEpoch(prisma,signed.campaignId,signed.mac,{gateway:!!signed.gateway})!==(signed.resetEpoch||''))return portalConnectionFailure(req,403);
  return portalGrantResponse(req,row);
 }catch(error){
  return portalConnectionFailure(req,error instanceof CampaignHotspotError?error.status:503);
 }
}
export const GET = withSourceRateLimit('portalRead', handleGET);
