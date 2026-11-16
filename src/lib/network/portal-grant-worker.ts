import {redis,isVideoWatched} from '@/lib/redis';
import {prisma} from '@/lib/prisma';
import {cleanMac,hasPublishedGate,readPortalSessionId,resolvePortalAccess} from '@/lib/attendance/runtime';
import {authorizeUnifiPortal} from './campaign-hotspot';
import {CampaignHotspotError} from './campaign-hotspot-policy';
import {resolveConnection} from './connections';
import {assertPortalLeaseSource} from './portal-source';
import {processPortalGrantAttempt} from './portal-grant-attempts';
let running=false,lastRetention=0,wakeRequested=false,wakeScheduled=false;
/** Coalesce admissions; work admitted during a tick is picked up as it exits. */
export function wakePortalGrantWorker():void{
 wakeRequested=true;
 if(running||wakeScheduled)return;
 wakeScheduled=true;
 queueMicrotask(()=>{wakeScheduled=false;void runPortalGrantTick().catch(()=>console.error('[portal-grant] worker wake failed'));});
}
/** Durable bounded recovery is independent of the browser and survives disconnects. */
export async function runPortalGrantTick():Promise<void>{
 if(process.env.PORTAL_DURABLE_CONNECT_ENABLED!=='true'||process.env.APP_SERVER_MODE==='frontend'||running)return;
 running=true;wakeRequested=false;
 try{
  const now=new Date(),rows=await prisma.portalGrantAttempt.findMany({where:{state:{in:['accepted','resolving','granting','confirming','retryable']},retryAt:{lte:now},OR:[{leaseUntil:null},{leaseUntil:{lte:now}}]},orderBy:{retryAt:'asc'},take:8,select:{id:true}});
  const results=await Promise.allSettled(rows.map(row=>processPortalGrantAttempt(prisma,row.id,{
   record:timing=>console.info('[portal-grant-timing]',timing),
   validate:async(token,attempt)=>{
    const signed=readPortalSessionId(token);if(!signed)throw new CampaignHotspotError('Invalid frozen consent',403);
    const [runtime,connection]=await Promise.all([resolvePortalAccess(prisma,signed,token),resolveConnection('UNIFI')]);
    if(!runtime||runtime.attendanceAmbiguous||runtime.attendanceScopeExcluded||connection.id!==attempt.connectionId||runtime.campaign?.id!==attempt.campaignId||runtime.campaign?.wlanConfId&&runtime.campaign.wlanConfId!==attempt.wlanId)throw new CampaignHotspotError('Portal policy changed',403);
    if(hasPublishedGate(runtime.layout,'video_gate',runtime.device)&&!(await isVideoWatched(`${runtime.portalSessionId}:${cleanMac(signed.mac)}`)))throw new CampaignHotspotError('Published video is not complete',403);
   },source:assertPortalLeaseSource,authorize:(token,acceptedAt,beforeNative)=>authorizeUnifiPortal(token,acceptedAt,async()=>{
    await beforeNative();
    // Proof may expire, or a revision/Reset may change while controller/AP checks run.
    const signed=readPortalSessionId(token);
    const current=signed?await resolvePortalAccess(prisma,signed,token):null;
    if(!current)throw new CampaignHotspotError('Portal policy changed',403);
    if(hasPublishedGate(current.layout,'video_gate',current.device)&&!(await isVideoWatched(`${current.portalSessionId}:${cleanMac(signed!.mac)}`)))throw new CampaignHotspotError('Published video is not complete',403);
   }),
  })));
  const [pending,recovery]=await Promise.all([
   prisma.portalGrantAttempt.aggregate({where:{state:{in:['accepted','resolving','granting','confirming','retryable']},expiresAt:{gt:now}},_count:true,_min:{acceptedAt:true}}),
   prisma.portalGrantAttempt.aggregate({where:{state:'retryable',expiresAt:{gt:now}},_min:{acceptedAt:true}}),
  ]);
  if(Date.now()-lastRetention>3600000){
   await prisma.portalGrantAttempt.deleteMany({where:{state:{in:['ready','expired','denied']},expiresAt:{lt:new Date(Date.now()-7*86400000)}}});lastRetention=Date.now();
  }
  const failed=results.filter(r=>r.status==='rejected').length;
  await redis.set('portal-grant:status',JSON.stringify({enabled:true,status:failed?'needs-attention':'healthy',lastRunAt:new Date().toISOString(),pending:pending._count,pendingOldestAgeMs:pending._min.acceptedAt?Date.now()-pending._min.acceptedAt.getTime():0,recoveryOldestAgeMs:recovery._min.acceptedAt?Date.now()-recovery._min.acceptedAt.getTime():0,failed}),'EX',120);
 }finally{running=false;if(wakeRequested)wakePortalGrantWorker();}
}
export function startPortalGrantWorker(intervalMs=1000):void{
 const timer=setInterval(()=>{void runPortalGrantTick().catch(()=>console.error('[portal-grant] worker tick failed'));},intervalMs);timer.unref?.();
}
