import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {resolveConnection} from './connections';
import {configuredHotspotSites,hotspotClient,controllerRows,readHotspotWlans,effectiveHotspotCampaigns} from './campaign-hotspot';
import {parseHotspotOwnership,hotspotOwnershipKey,matchCampaign,isOpenWlan,wlanName,normalizeMac,normalizeSsid,validMac} from './campaign-hotspot-policy';
import {parseGuestSession,sessionKey,type CampaignGuestSession} from './campaign-sessions';
import {SESSION_PREFIX,readSessionPolicyConfig,sessionPolicyKey,workSessionDeadline} from './campaign-session-policy';
import {readManagedApSnapshot} from './ap-ssh';
import {mappedGuestWlan} from './unifi-vap-identity';
import {prewarmTimedGuest,prewarmGeneration,type VerifiedGuestAp} from './campaign-session-prewarm';
import {parseWarmMark,shouldQueuePrewarm,warmTargetRank} from './campaign-prewarm-policy';

type Row=Record<string,any>;
type CacheAp={name:string;apMac:string;checkedAt:number;members:Set<string>;wlans:Array<{wlanId:string;ssid:string}>};
type CachedFleet={at:number;aps:CacheAp[];failed:number};
const fleets=new Map<string,CachedFleet>(),pageCursors=new Map<string,string>(),clientCursors=new Map<string,string>();
export const CAMPAIGN_PREWARM_STATUS_KEY='campaign-prewarm:status';
function rotate<T extends {key:string}>(rows:T[],map:Map<string,string>,key:string,limit:number):T[]{
 const sorted=[...rows].sort((a,b)=>a.key.localeCompare(b.key));if(!sorted.length)return [];
 const cursor=map.get(key),next=cursor?sorted.findIndex(r=>r.key>cursor):0,start=next<0?0:next;
 const chosen=Array.from({length:Math.min(limit,sorted.length)},(_,i)=>sorted[(start+i)%sorted.length]);map.set(key,chosen[chosen.length-1].key);return chosen;
}
async function fleet(client:ReturnType<typeof hotspotClient>,connectionId:string,site:string):Promise<CachedFleet>{
 const key=connectionId+':'+site,old=fleets.get(key);if(old&&Date.now()-old.at<30000)return old;
 const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(controllerRows),client.siteRequest('get/setting').then(controllerRows)]);
 const aps=devices.filter(d=>d.type==='uap'&&d.state===1&&Array.isArray(d.vap_table)&&d.vap_table.some((v:Row)=>v.is_guest===true)),mgmt=settings.find(s=>s.key==='mgmt');
 if(!mgmt||aps.length>96||aps.some(d=>!validMac(normalizeMac(d.mac)))||new Set(aps.map(d=>normalizeMac(d.mac))).size!==aps.length)throw Error('Invalid prewarm AP discovery');
 const result:CachedFleet={at:0,aps:[],failed:0};let index=0;
 await Promise.all(Array.from({length:Math.min(8,aps.length)},async()=>{while(index<aps.length){const ap=aps[index++];try{
  const username=mgmt.x_ssh_username??mgmt.ssh_username,password=mgmt.x_ssh_password??mgmt.ssh_password;
  if(typeof ap.ip!=='string'||typeof username!=='string'||typeof password!=='string')throw Error('Invalid managed AP connection');
  const snapshot=await readManagedApSnapshot({connectionId,site,apMac:normalizeMac(ap.mac),host:ap.ip,username,password,requirePinned:true,deadlineMs:6000,priority:'background'}) as Row;
  if(!Array.isArray(snapshot.vap_table)||!Array.isArray(snapshot.guestAuthorizedMacs))throw Error('Invalid AP cache proof');
  const wlans=snapshot.vap_table.flatMap((v:Row)=>{const wlanId=mappedGuestWlan(v,ap.vap_table);return wlanId&&v.up===true&&v.state==='RUN'?[{wlanId,ssid:normalizeSsid(v.essid)}]:[];});
  result.aps.push({name:typeof ap.name==='string'?ap.name:'',apMac:normalizeMac(ap.mac),checkedAt:Date.now(),members:new Set(snapshot.guestAuthorizedMacs.map(normalizeMac)),wlans});
 }catch{result.failed++;}}}));result.at=Date.now();fleets.set(key,result);return result;
}
/** Prepare already-consented MACs before their next AP arrival; never open an unknown MAC. */
export async function runCampaignPrewarmTick():Promise<void>{
 if(process.env.APP_SERVER_MODE!=='backend'||process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||process.env.UNIFI_ROAMING_PREWARM_ENABLED!=='true')return;
 const start=Date.now();let apReads=0,apFailed=0,queued=0,confirmed=0,pending=0,failed=0,remaining=0,considered=0;
 try{
  const connection=await resolveConnection('UNIFI');
  for(const site of configuredHotspotSites(connection)){
   const client=hotspotClient(connection,site);
   const [cache,wlans,campaigns,owned,records]=await Promise.all([fleet(client,connection.id,site),readHotspotWlans(client),effectiveHotspotCampaigns(),prisma.systemSetting.findUnique({where:{key:hotspotOwnershipKey(connection.id,site)}}),prisma.systemSetting.findMany({where:{key:{startsWith:SESSION_PREFIX+connection.id+':'+site+':'},value:{path:['state'],equals:'active'}}})]);
   apReads+=cache.aps.length;apFailed+=cache.failed;
   const ownership=parseHotspotOwnership(owned?.value);if(!ownership||ownership.connectionId!==connection.id||ownership.site!==site)continue;
   const scopes=records.flatMap(record=>{try{const s=parseGuestSession(record.value);return record.key===sessionKey(s)&&s.state==='active'&&!s.resetRequired&&!s.accessMode&&s.expiresAt>Date.now()&&!(s as Row).roamingPending?[{key:record.key,scope:s}]:[];}catch{return [];}});
   const page=rotate(scopes,pageCursors,connection.id+':'+site,128);
   const policyIds=Array.from(new Set(page.map(r=>r.scope.campaignId)));
   const policies=new Map(await Promise.all(policyIds.map(async id=>[id,readSessionPolicyConfig((await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(id)}}))?.value)] as const)));
   const contexts=page.flatMap(record=>{
    const s=record.scope,w=wlans.find(w=>w._id===s.wlanId&&w.is_guest===true&&isOpenWlan(w)&&ownership.wlans.some(o=>o.wlanId===w._id)&&wlanName(w)===s.ssid);if(!w)return [];
    const c=matchCampaign(w,wlans,campaigns,site,new Date(),configuredHotspotSites(connection)[0]);if(!c||c.id!==s.campaignId)return [];
    const deadline=Math.min(s.expiresAt,workSessionDeadline(s,policies.get(s.campaignId)!),new Date(c.endTime).getTime());if(deadline<=Date.now()+75000)return [];
    const source=cache.aps.find(a=>a.apMac===s.apMac)?.name||'';
    const targets=cache.aps.filter(a=>a.wlans.some(w=>w.wlanId===s.wlanId&&w.ssid===s.ssid)&&Date.now()-a.checkedAt<=45000).sort((a,b)=>warmTargetRank(source,a.name)-warmTargetRank(source,b.name)||a.apMac.localeCompare(b.apMac));
    return [{...record,deadline,end:new Date(c.endTime),generation:prewarmGeneration(s),targets}];
   });
   const pairs=contexts.flatMap(c=>c.targets.map(ap=>({c,ap,key:`campaign-prewarm:ap:${connection.id}:${site}:${c.scope.mac}:${ap.apMac}`})));
   const marks=pairs.length?await redis.mget(...pairs.map(p=>p.key)):[];
   const queues=new Map<string,typeof pairs>();
   pairs.forEach((p,i)=>{
    const mark=parseWarmMark(marks[i]),member=p.ap.members.has(p.c.scope.mac),same=mark?.generation===p.c.generation&&mark?.deadline===p.c.deadline&&mark?.accepted===true;
    if(same&&member){confirmed++;return;}remaining++;
    if(shouldQueuePrewarm(mark,p.c.generation,p.c.deadline,member,Date.now())){const list=queues.get(p.c.key)||[];list.push(p);queues.set(p.c.key,list);}
   });
   const groups=contexts.filter(c=>queues.has(c.key));
   const recent=groups.filter(c=>Date.now()-c.scope.authorizedAt<90000).sort((a,b)=>b.scope.authorizedAt-a.scope.authorizedAt).slice(0,4);
   const selected=[...recent,...rotate(groups.filter(c=>!recent.some(r=>r.key===c.key)),clientCursors,connection.id+':'+site,8-recent.length)];
   let next=0;await Promise.all(Array.from({length:Math.min(4,selected.length)},async()=>{while(next<selected.length){const c=selected[next++];for(const pair of (queues.get(c.key)||[]).slice(0,4)){
    considered++;try{
     const target:VerifiedGuestAp={verified:true,checkedAt:pair.ap.checkedAt,connectionId:connection.id,site,apMac:pair.ap.apMac,wlanId:c.scope.wlanId,ssid:c.scope.ssid};
     const result=await prewarmTimedGuest(c.scope,target,client,c.end);
     if(result.status==='ineligible')continue;
     const accepted=result.status==='queued';if(accepted)queued++;else pending++;
     const ttl=accepted?Math.max(1,result.deadline-Date.now()):15000;
     await redis.set(pair.key,JSON.stringify({generation:c.generation,deadline:c.deadline,sentAt:Date.now(),accepted}),'PX',ttl);
    }catch{failed++;}
   }}}));
  }
  await redis.set(CAMPAIGN_PREWARM_STATUS_KEY,JSON.stringify({status:failed||apFailed?'needs-attention':remaining?'warming':'healthy',lastRunAt:new Date().toISOString(),apReads,apFailed,considered,queued,confirmed,pending,failed,remaining,durationMs:Date.now()-start}),'EX',120);
 }catch{await redis.set(CAMPAIGN_PREWARM_STATUS_KEY,JSON.stringify({status:'error',lastRunAt:new Date().toISOString(),error:'Không thể chuẩn bị quyền WiFi; sẽ thử lại.'}),'EX',120).catch(()=>{});}
}
const state=globalThis as unknown as {campaignPrewarmTimer?:ReturnType<typeof setTimeout>};
export function startCampaignPrewarmWorker(intervalMs=2000):void{
 if(process.env.APP_SERVER_MODE!=='backend'||process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||process.env.UNIFI_ROAMING_PREWARM_ENABLED!=='true'||state.campaignPrewarmTimer)return;
 const tick=async()=>{try{await runCampaignPrewarmTick();}finally{state.campaignPrewarmTimer=setTimeout(()=>{void tick();},intervalMs);state.campaignPrewarmTimer.unref?.();}};
 state.campaignPrewarmTimer=setTimeout(()=>{void tick();},1000);state.campaignPrewarmTimer.unref?.();
}
