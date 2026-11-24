import {recoverPendingPortalGrant,observePortalDiscovery} from './portal-recovery';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {resolveConnection} from './connections';
import {configuredHotspotSites,controllerRows,effectiveHotspotCampaigns,hotspotClient,readHotspotWlans} from './campaign-hotspot';
import {hotspotOwnershipKey,isOpenWlan,matchCampaign,normalizeMac,normalizeSsid,parseHotspotOwnership,validMac,wlanName} from './campaign-hotspot-policy';
import {adoptRollingWorkSession,parseGuestSession,sessionKey} from './campaign-sessions';
import {resumeTimedGuest} from './campaign-session-roaming';
import {readUnifiPortalAssociation} from './unifi-portal-association';
import {observeRoamingAps,mergeRoamingObservations} from './roaming-ap-observer';

export const CAMPAIGN_ROAMING_STATUS_KEY='campaign-roaming:status';
const cursors=new Map<string,number>();
/** Independent of slow expiry/cache cleanup: inspect live stations, not every historical MAC. */
export async function runCampaignRoamingTick():Promise<void>{
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||process.env.APP_SERVER_MODE!=='backend')return;
 const startedAt=Date.now();let restored=0,pending=0,failed=0,considered=0,audited=0,observerReads=0,observerFailed=0,observedStations=0,recoveryAttempted=0,discoveryWaiting=0,discoveryNudged=0;
 try{
  // Every guest SSID is on the MikroTik Hotspot gateway: no UniFi guest grant to roam or
  // resume, so do not poll the controller every 2 s. Rollback to UniFi resumes this worker.
  if(!(await effectiveHotspotCampaigns()).length){await redis.set(CAMPAIGN_ROAMING_STATUS_KEY,JSON.stringify({status:'idle',lastRunAt:new Date().toISOString(),reason:'no-unifi-guest-campaign'}),'EX',60);return;}
  const connection=await resolveConnection('UNIFI');
  for(const site of configuredHotspotSites(connection)){
   const client=hotspotClient(connection,site);
   const [reported,observed]=await Promise.all([client.siteRequest('stat/sta').then(controllerRows),observeRoamingAps(client,connection.id,site)]);
   observerReads+=observed.read;observerFailed+=observed.failed;observedStations+=observed.stations.length;
   const stations=mergeRoamingObservations(reported,observed.stations).filter(s=>s.is_wired===false&&s.is_guest!==false&&validMac(normalizeMac(s.mac))&&validMac(normalizeMac(s.ap_mac)));
   if(!stations.length)continue;
   const [wlans,campaigns,owned,records]=await Promise.all([readHotspotWlans(client),effectiveHotspotCampaigns(),prisma.systemSetting.findUnique({where:{key:hotspotOwnershipKey(connection.id,site)}}),prisma.systemSetting.findMany({where:{key:{in:stations.map(s=>sessionKey({connectionId:connection.id,site,mac:normalizeMac(s.mac)}))}}})]);
   const ownership=parseHotspotOwnership(owned?.value);
   if(!ownership||ownership.connectionId!==connection.id||ownership.site!==site)continue;
   const candidates=stations.flatMap(station=>{
    const mac=normalizeMac(station.mac),key=sessionKey({connectionId:connection.id,site,mac});
    if(stations.filter(s=>normalizeMac(s.mac)===mac).length!==1)return [];
    const record=records.find(r=>r.key===key);if(!record)return [];
    try{
     const prior=parseGuestSession(record.value);
     if(sessionKey(prior)!==key||(prior.state!=='active'&&!(process.env.UNIFI_WORK_RESET_DRAIN_ENABLED==='true'&&prior.state==='pending'&&prior.authorizationPendingUntil&&prior.authorizationResetEpoch!==undefined))||prior.resetRequired||prior.accessMode||prior.expiresAt<=Date.now())return [];
     const apMac=normalizeMac(station.ap_mac),ssid=normalizeSsid(station.essid??station.ssid);
     if(ssid!==normalizeSsid(prior.ssid)||((station.wlanconf_id??station.wlan_id)&&(station.wlanconf_id??station.wlan_id)!==prior.wlanId))return [];
     const urgent=station.authorized!==true||apMac!==normalizeMac(prior.apMac)||Boolean((prior as {roamingPending?:boolean}).roamingPending);
     const matches=wlans.filter(w=>w._id===prior.wlanId&&ownership.wlans.some(o=>o.wlanId===w._id)&&isOpenWlan(w)&&w.is_guest===true&&wlanName(w)===ssid&&matchCampaign(w,wlans,campaigns,site,new Date(),configuredHotspotSites(connection)[0])?.id===prior.campaignId);
     if(matches.length!==1)return [];
     const campaign=matchCampaign(matches[0],wlans,campaigns,site,new Date(),configuredHotspotSites(connection)[0])!;
     return [{urgent:urgent||prior.state==='pending',recoverPending:prior.state==='pending',scope:{...prior,apMac,ssid},end:new Date(campaign.endTime),context:{mac,apMac,ssid,unifiSite:site}}];
    }catch{return [];}
   });
   if(process.env.UNIFI_WORK_RESET_DRAIN_ENABLED==='true'){
    const discoverable=stations.filter(station=>station.apControlVerified===true&&station.authorized===false&&!candidates.some(c=>c.scope.mac===normalizeMac(station.mac)));
    const cursorKey=connection.id+':'+site+':discovery',cursor=cursors.get(cursorKey)??0;
    for(let i=0;i<Math.min(2,discoverable.length);i++){
     const station=discoverable[(cursor+i)%discoverable.length],ssid=normalizeSsid(station.essid??station.ssid);
     const matches=wlans.filter(w=>ownership.wlans.some(o=>o.wlanId===w._id)&&isOpenWlan(w)&&w.is_guest===true&&wlanName(w)===ssid&&(!(station.wlanconf_id??station.wlan_id)||(station.wlanconf_id??station.wlan_id)===w._id)&&matchCampaign(w,wlans,campaigns,site,new Date(),configuredHotspotSites(connection)[0]));
     if(matches.length!==1||stations.filter(s=>normalizeMac(s.mac)===normalizeMac(station.mac)).length!==1)continue;
     const wlan=matches[0],campaign=matchCampaign(wlan,wlans,campaigns,site,new Date(),configuredHotspotSites(connection)[0])!;
     try{const result=await observePortalDiscovery({connectionId:connection.id,site,campaignId:campaign.id,wlanId:wlan._id,ssid,mac:normalizeMac(station.mac),apMac:normalizeMac(station.ap_mac)},station,client);if(result==='nudged')discoveryNudged++;else if(result==='waiting')discoveryWaiting++;}catch(error){if((error as {status?:number})?.status!==409)failed++;}
    }
    if(discoverable.length)cursors.set(cursorKey,(cursor+2)%discoverable.length);
   }
   if(!candidates.length)continue;
   // Controller-authorized is not AP forwarding evidence. Audit a bounded,
   // rotating healthy queue as well; an AP move keeps its independent fast lane.
   const pick=(queue:typeof candidates,limit:number,suffix:string)=>{
    if(!queue.length)return [];
    const key=connection.id+':'+site+suffix,cursor=cursors.get(key)??0;
    const selected=Array.from({length:Math.min(limit,queue.length)},(_,i)=>queue[(cursor+i)%queue.length]);
    cursors.set(key,(cursor+selected.length)%queue.length);return selected;
   };
   const selected=[...pick(candidates.filter(c=>c.urgent),12,':urgent'),...pick(candidates.filter(c=>!c.urgent),8,':audit')];
   for(let index=0;index<selected.length;index+=4)await Promise.allSettled(selected.slice(index,index+4).map(async candidate=>{
    considered++;if(!candidate.urgent)audited++;
    try{
     if(candidate.recoverPending){recoveryAttempted++;await recoverPendingPortalGrant(candidate.scope,client,candidate.end,confirm=>readUnifiPortalAssociation(client,connection.id,candidate.context,candidate.scope.wlanId,undefined,confirm));return;}
     if(process.env.UNIFI_WORK_RESET_DRAIN_ENABLED==='true'&&(candidate.scope.workResetQueueVersion!==1||Math.min(candidate.scope.expiresAt,candidate.scope.nativeExpiresAt??0)<=Date.now()+30*60000))await adoptRollingWorkSession(sessionKey(candidate.scope),candidate.scope,client,candidate.end,()=>readUnifiPortalAssociation(client,connection.id,candidate.context,candidate.scope.wlanId,undefined,true));
     const result=await resumeTimedGuest(candidate.scope,client,candidate.end,confirm=>readUnifiPortalAssociation(client,connection.id,candidate.context,candidate.scope.wlanId,undefined,confirm));
     if(result==='authorized')restored++;else if(result==='pending')pending++;
    }catch(error){if((error as {status?:number})?.status===409)pending++;else failed++;}
   }));
  }
  await redis.set(CAMPAIGN_ROAMING_STATUS_KEY,JSON.stringify({status:failed||observerFailed?'needs-attention':'healthy',lastRunAt:new Date().toISOString(),considered,audited,restored,pending,failed,recoveryAttempted,discoveryWaiting,discoveryNudged,observerReads,observerFailed,observedStations,durationMs:Date.now()-startedAt}),'EX',60);
 }catch{await redis.set(CAMPAIGN_ROAMING_STATUS_KEY,JSON.stringify({status:'error',lastRunAt:new Date().toISOString(),error:'Không thể kiểm tra chuyển vùng WiFi; sẽ thử lại.'}),'EX',60).catch(()=>{});}
}
const state=globalThis as unknown as {campaignRoamingTimer?:ReturnType<typeof setTimeout>};
export function startCampaignRoamingWorker(intervalMs=2000):void{
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||process.env.APP_SERVER_MODE!=='backend'||state.campaignRoamingTimer)return;
 const tick=async()=>{try{await runCampaignRoamingTick();}finally{state.campaignRoamingTimer=setTimeout(()=>{void tick();},intervalMs);state.campaignRoamingTimer.unref?.();}};
 state.campaignRoamingTimer=setTimeout(()=>{void tick();},1000);state.campaignRoamingTimer.unref?.();
}
