import {hasAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
import {redis,isVideoWatched} from '@/lib/redis';
import {prisma} from '@/lib/prisma';
import {cleanMac,hasPublishedGate,readPortalSessionId,resolvePortalAccess} from '@/lib/attendance/runtime';
import {authorizeUnifiPortal} from './campaign-hotspot';
import {CampaignHotspotError} from './campaign-hotspot-policy';
import {resolveConnection} from './connections';
import {assertPortalLeaseSource} from './portal-source';
import {processPortalGrantAttempt,DEVICE_AWAY,type GrantProcessor} from './portal-grant-attempts';
import {normalizeMac} from './campaign-hotspot-policy';
const ACTIVE_STATES=['accepted','resolving','granting','confirming','retryable'];
const intEnv=(name:string,fallback:number,min:number,max:number)=>{const v=Number(process.env[name]);return Number.isInteger(v)&&v>=min&&v<=max?v:fallback;};
/** Concurrent attempts in this process. AP SSH admission (ap-work-scheduler) and
 * the controller still bound the native work; this only removes worker queueing. */
export const GRANT_MAX_INFLIGHT=intEnv('PORTAL_GRANT_MAX_INFLIGHT',24,1,64);
/** One busy room AP must not occupy every worker slot. */
export const GRANT_MAX_PER_AP=intEnv('PORTAL_GRANT_MAX_PER_AP',8,1,32);
/** Sleeping (DEVICE_AWAY) attempts are re-checked against one shared station read. */
const PRESENCE_INTERVAL_MS=3000;
type PresenceReader=(connectionId:string,site:string)=>Promise<Set<string>>;
/** Live controller association only (never cached): a sleeping attempt resumes
 * when its MAC is wirelessly associated again. AP proof is still required later. */
const readPresence:PresenceReader=async(connectionId,site)=>{
 const connection=await resolveConnection('UNIFI',undefined,connectionId);
 const {hotspotClient,controllerRows}=await import('./campaign-hotspot');
 const rows=controllerRows(await hotspotClient(connection,site).siteRequest('stat/sta'));
 return new Set(rows.filter(r=>r.is_wired===false).map(r=>normalizeMac(r.mac)));
};
let presenceReader:PresenceReader=readPresence,lastPresence=0,dormant=0;
const inflight=new Map<string,string>();
let claiming=false,lastRetention=0,lastStatus=0,failures=0,wakeRequested=false,wakeScheduled=false;
const leaseFree=(now:Date)=>({OR:[{leaseUntil:null},{leaseUntil:{lte:now}}]});
const notInflight=()=>inflight.size?{id:{notIn:Array.from(inflight.keys())}}:{};
/** Sleeping attempts whose device is associated again; one station read per site. */
async function returningAttempts(now:Date):Promise<{id:string;apMac?:string}[]>{
 if(Date.now()-lastPresence<PRESENCE_INTERVAL_MS)return [];
 lastPresence=Date.now();
 const rows:{id:string;apMac?:string;mac:string;connectionId:string;site:string}[]=await prisma.portalGrantAttempt.findMany({where:{state:'retryable',errorCode:DEVICE_AWAY,expiresAt:{gt:now},AND:[leaseFree(now)],...notInflight()},orderBy:{retryAt:'asc'},take:500,select:{id:true,apMac:true,mac:true,connectionId:true,site:true}});
 dormant=rows.length;if(!rows.length)return [];
 const present=new Map<string,Set<string>>();
 for(const scope of new Set(rows.map(r=>r.connectionId+'\u0000'+r.site))){
  const [connectionId,site]=scope.split('\u0000');
  try{present.set(scope,await presenceReader(connectionId,site));}catch{present.set(scope,new Set());}
 }
 return rows.filter(r=>present.get(r.connectionId+'\u0000'+r.site)?.has(normalizeMac(r.mac)));
}
/** Coalesce admissions; work admitted during a claim is picked up as it exits. */
export function wakePortalGrantWorker():void{
 wakeRequested=true;
 if(claiming||wakeScheduled)return;
 wakeScheduled=true;
 queueMicrotask(()=>{wakeScheduled=false;void runPortalGrantTick().catch(()=>console.error('[portal-grant] worker wake failed'));});
}
/** Same gates as /api/connect admission: video, and attendance unless registered/guest/skipped (F-cfac79ae82). */
async function assertPublishedGates(runtime:NonNullable<Awaited<ReturnType<typeof resolvePortalAccess>>>,mac:string):Promise<void>{
 if(hasPublishedGate(runtime.layout,'video_gate',runtime.device)&&!(await isVideoWatched(`${runtime.portalSessionId}:${cleanMac(mac)}`)))throw new CampaignHotspotError('Published video is not complete',403);
 if(runtime.attendanceSession&&!runtime.isAlreadyRegistered&&!runtime.isGuest&&(runtime.strictMeetingAttendanceRequired||hasPublishedGate(runtime.layout,'attendance_gate',runtime.device)&&!(await hasAttendanceGuestSkip(runtime.portalSessionId))))throw new CampaignHotspotError('Attendance registration required',403);
}
const deps:GrantProcessor={
 record:timing=>console.info('[portal-grant-timing]',timing),
 validate:async(token,attempt)=>{
  const signed=readPortalSessionId(token);if(!signed)throw new CampaignHotspotError('Invalid frozen consent',403);
  const [runtime,connection]=await Promise.all([resolvePortalAccess(prisma,signed,token),resolveConnection('UNIFI')]);
  if(!runtime||runtime.attendanceAmbiguous||runtime.attendanceScopeExcluded||connection.id!==attempt.connectionId||runtime.campaign?.id!==attempt.campaignId||runtime.campaign?.wlanConfId&&runtime.campaign.wlanConfId!==attempt.wlanId)throw new CampaignHotspotError('Portal policy changed',403);
  await assertPublishedGates(runtime,signed.mac);
 },source:(source,mac)=>assertPortalLeaseSource(source,mac),authorize:(token,acceptedAt,beforeNative)=>authorizeUnifiPortal(token,acceptedAt,async()=>{
  await beforeNative();
  // Proof may expire, or a revision/Reset may change while controller/AP checks run.
  const signed=readPortalSessionId(token);
  const current=signed?await resolvePortalAccess(prisma,signed,token):null;
  if(!current)throw new CampaignHotspotError('Portal policy changed',403);
  await assertPublishedGates(current,signed!.mac);
 }),
};
/** Each attempt runs independently: a slow AP or departed device never holds back the next click. */
function start(id:string,apMac:string):void{
 inflight.set(id,apMac);
 // Wake immediately only after a normal outcome. An unexpected failure waits for
 // the interval tick so a broken dependency cannot become a hot retry loop.
 void processPortalGrantAttempt(prisma,id,deps)
  .then(()=>{inflight.delete(id);wakePortalGrantWorker();},()=>{inflight.delete(id);failures++;});
}
/** Durable bounded recovery is independent of the browser and survives disconnects. */
export async function runPortalGrantTick():Promise<void>{
 if(process.env.PORTAL_DURABLE_CONNECT_ENABLED!=='true'||process.env.APP_SERVER_MODE==='frontend'||claiming)return;
 claiming=true;wakeRequested=false;
 try{
  const now=new Date(),free=GRANT_MAX_INFLIGHT-inflight.size;
  if(free>0){
   // New clicks (no failed retries yet) first, then the oldest due retry.
   // Sleeping DEVICE_AWAY attempts are excluded here; they only return through presence.
   const active:{id:string;apMac?:string}[]=await prisma.portalGrantAttempt.findMany({where:{state:{in:ACTIVE_STATES},retryAt:{lte:now},AND:[leaseFree(now),{OR:[{errorCode:null},{errorCode:{not:DEVICE_AWAY}}]}],...notInflight()},orderBy:[{retries:'asc'},{retryAt:'asc'}],take:GRANT_MAX_INFLIGHT*4,select:{id:true,apMac:true}});
   const rows=[...active,...await returningAttempts(now).catch(()=>[])];
   const perAp=new Map<string,number>();for(const ap of inflight.values())perAp.set(ap,(perAp.get(ap)??0)+1);
   let started=0;
   for(const row of rows){
    if(started>=free)break;
    const ap=row.apMac??'';if((perAp.get(ap)??0)>=GRANT_MAX_PER_AP)continue;
    perAp.set(ap,(perAp.get(ap)??0)+1);started++;start(row.id,ap);
   }
  }
  // Status/retention are bookkeeping; bound them independently of wake frequency.
  if(Date.now()-lastStatus>=1000){
   lastStatus=Date.now();
   const [pending,recovery]=await Promise.all([
    prisma.portalGrantAttempt.aggregate({where:{state:{in:ACTIVE_STATES},expiresAt:{gt:now},OR:[{errorCode:null},{errorCode:{not:DEVICE_AWAY}}]},_count:true,_min:{acceptedAt:true}}),
    prisma.portalGrantAttempt.aggregate({where:{state:'retryable',expiresAt:{gt:now},OR:[{errorCode:null},{errorCode:{not:DEVICE_AWAY}}]},_min:{acceptedAt:true}}),
   ]);
   if(Date.now()-lastRetention>3600000){
    await prisma.portalGrantAttempt.deleteMany({where:{state:{in:['ready','expired','denied']},expiresAt:{lt:new Date(Date.now()-7*86400000)}}});lastRetention=Date.now();
   }
   const failed=failures;failures=0;
   await redis.set('portal-grant:status',JSON.stringify({enabled:true,status:failed?'needs-attention':'healthy',lastRunAt:new Date().toISOString(),pending:pending._count,inflight:inflight.size,dormant,pendingOldestAgeMs:pending._min.acceptedAt?Date.now()-pending._min.acceptedAt.getTime():0,recoveryOldestAgeMs:recovery._min.acceptedAt?Date.now()-recovery._min.acceptedAt.getTime():0,failed}),'EX',120);
  }
 }finally{claiming=false;if(wakeRequested)wakePortalGrantWorker();}
}
export function startPortalGrantWorker(intervalMs=1000):void{
 const timer=setInterval(()=>{void runPortalGrantTick().catch(()=>console.error('[portal-grant] worker tick failed'));},intervalMs);timer.unref?.();
}
/** Test helper: the worker keeps process-local state between ticks. */
export function resetPortalGrantWorkerForTests(reader?:PresenceReader):void{inflight.clear();claiming=false;lastRetention=0;lastStatus=0;failures=0;wakeRequested=false;wakeScheduled=false;lastPresence=0;dormant=0;presenceReader=reader??readPresence;}
