import {assertPortalOriginReady} from './portal-origin-readiness';
import {readBlockingGuestPulses} from './unifi-guest-pulse';
import {rollingWorkResetEnabled,queuedWorkResetDue,needsRollingWorkAdoption} from './campaign-session-policy';
import {readUnifiPortalAssociation} from './unifi-portal-association';
import {CampaignHotspotError,GuestClientPendingError,normalizeSsid} from './campaign-hotspot-policy';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {readDeviceExemption} from './unifi-exempt-store';
import {resolveConnection} from './connections';
import {configuredHotspotSites,controllerRows,effectiveHotspotCampaigns,hotspotClient,readHotspotWlans} from './campaign-hotspot';
import {hotspotOwnershipKey,isOpenWlan,matchCampaign,normalizeMac,parseHotspotOwnership,validGuestClient,validMac,wlanName} from './campaign-hotspot-policy';
import {CampaignSessionPolicy,SESSION_PREFIX,SESSION_POLICY_PREFIX,readSessionPolicyConfig,previousWorkSessionBoundary,workSessionDeadline,hasWorkSessionNativeCap,sessionPolicyKey} from './campaign-session-policy';
import {resetWorkSessionCampaign} from './campaign-session-management';
import {adoptRollingWorkSession,expireTimedGuest,releaseTimedGuest,retargetExemptSession,parseGuestSession,sessionKey,sessionFailureReason} from './campaign-sessions';
export const CAMPAIGN_SESSION_STATUS_KEY='campaign-session:status';
// Stable-key rotation survives changing result order and does not pin cleanup to
// the same permanently offline APs at the head of the database result.
const cleanupCursors=new Map<string,string>();
function cleanupBatch<T extends {key:string}>(scope:string,records:T[],limit=3):T[]{
 const sorted=[...records].sort((a,b)=>a.key.localeCompare(b.key));if(!sorted.length)return [];
 const prior=cleanupCursors.get(scope);const next=prior?sorted.findIndex(row=>row.key>prior):0;const start=next<0?0:next;
 const batch=Array.from({length:Math.min(limit,sorted.length)},(_,i)=>sorted[(start+i)%sorted.length]);
 cleanupCursors.set(scope,batch[batch.length-1].key);return batch;
}
export async function runCampaignSessionTick():Promise<void> {
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||process.env.APP_SERVER_MODE!=='backend')return;
 let revoked=0,released=0,waiting=0,blocked=0,legacyBlocked=0,failed=0,authorizing=0,deferred=0,adopted=0,adoptionPending=0,adoptionPresentPending=0;
 const failureReasons={'unknown-station':0,'ap-timeout':0,'controller-timeout':0,'revoke-readback':0,'controller-refused':0,other:0};
 const failureStages={adoption:0,policy:0,retarget:0,release:0,expire:0,'native-revoke':0,'native-readback':0,'cache-cleanup':0,reconnect:0};
 try {
  const stationSnapshots=new Map<string,Promise<Record<string,any>[]>>();
  const siteStations=(connectionId:string,site:string,client:ReturnType<typeof hotspotClient>)=>{const key=connectionId+':'+site;let result=stationSnapshots.get(key);if(!result){result=client.siteRequest('stat/sta').then(controllerRows);stationSnapshots.set(key,result);}return result;};
  const policyRows=await prisma.systemSetting.findMany({where:{key:{startsWith:SESSION_POLICY_PREFIX}}});
  const policies=new Map<string,CampaignSessionPolicy>();
  for(const row of policyRows){try{const id=row.key.slice(SESSION_POLICY_PREFIX.length);if(sessionPolicyKey(id)!==row.key)throw Error('Invalid policy key');const policy=readSessionPolicyConfig(row.value);policies.set(id,policy);if(policy.workSessionEnabled){const result=await resetWorkSessionCampaign(id,policy,previousWorkSessionBoundary(Date.now()));failed+=result.notQueued;failureStages.policy+=result.notQueued;}}catch{failed++;failureStages.policy++;}}
  const records=await prisma.systemSetting.findMany({where:{key:{startsWith:SESSION_PREFIX}}});
  if(rollingWorkResetEnabled()){
   const migrations=records.flatMap(record=>{try{const s=parseGuestSession(record.value),p=policies.get(s.campaignId);return p&&needsRollingWorkAdoption(s,p)?[{key:record.key,session:s}]:[];}catch{return [];}});
   adoptionPending=migrations.length;
   if(migrations.length){const c=await resolveConnection('UNIFI'),campaigns=await effectiveHotspotCampaigns();const present=new Set<string>();for(const site of configuredHotspotSites(c)){const client=hotspotClient(c,site),stations=await siteStations(c.id,site,client);for(const station of stations){if(station.is_wired===false)present.add(site+':'+normalizeMac(station.mac));}}
   const eligible=migrations.filter(r=>r.session.connectionId===c.id&&present.has(r.session.site+':'+r.session.mac));adoptionPresentPending=eligible.length;for(const row of cleanupBatch('rolling-adopt',eligible,2)){
    const s=row.session,campaign=campaigns.find(x=>x.id===s.campaignId);if(!campaign||s.connectionId!==c.id||!configuredHotspotSites(c).includes(s.site))continue;
    // Renewal of existing consent/native access uses direct current-AP proof.
    // Stale other-AP hints must not stop its lease; new-login discovery is unchanged.
    try{const client=hotspotClient(c,s.site),reported=(await siteStations(c.id,s.site,client)).filter(station=>normalizeMac(station.mac)===s.mac);if(reported.length!==1||!validMac(normalizeMac(reported[0].ap_mac)))continue;const status=await adoptRollingWorkSession(row.key,s,client,new Date(campaign.endTime),()=>readUnifiPortalAssociation(client,c.id,{mac:s.mac,ssid:s.ssid,apMac:normalizeMac(reported[0].ap_mac),unifiSite:s.site},s.wlanId,undefined,true,false));if(status==='adopted')adopted++;}catch(error){if(!(error instanceof GuestClientPendingError)&&!(error instanceof CampaignHotspotError&&error.status===409)){failed++;failureStages.adoption++;}}
   }}
  }
  const candidates=records.flatMap(record=>{
   try{const s=parseGuestSession(record.value);if((s.retryAt??0)>Date.now()){deferred++;return [];}const policy=policies.get(s.campaignId);const capped=policy?workSessionDeadline(s,policy):s.expiresAt;const needsCap=policy?.workSessionEnabled&&s.accessMode!=='exempt'&&['pending','active'].includes(s.state)&&(capped<s.expiresAt||!hasWorkSessionNativeCap(s,capped));const queueDue=policy&&queuedWorkResetDue(s,policy);if(!queueDue&&!needsCap&&s.state==='pending'&&s.accessMode!=='exempt'&&!s.resetRequired&&s.expiresAt>Date.now()&&(s.authorizationPendingUntil??0)>Date.now()){authorizing++;return [];}return (queueDue||needsCap||s.state==='revoked'&&s.cachePending?.length||s.state!=='revoked'&&(s.accessMode==='exempt'||(s.state!=='released'&&(s.state!=='active'||s.expiresAt<=Date.now()))))?[{key:record.key,session:s}]:[];}catch{blocked++;return [];}
  });
  const queue=candidates.filter(r=>{const p=policies.get(r.session.campaignId);return p&&queuedWorkResetDue(r.session,p);}),queueOldestAt=queue.length?Math.min(...queue.map(r=>r.session.workResetAt!)):null;
  if(queue.length){try{await assertPortalOriginReady();}catch{
   await redis.set(CAMPAIGN_SESSION_STATUS_KEY,JSON.stringify({status:'needs-attention',lastRunAt:new Date().toISOString(),resetPaused:true,pauseReason:'portal-origin-unavailable',queuePending:queue.length,queueOldestAt,queueOldestAgeMs:queueOldestAt===null?0:Date.now()-queueOldestAt,failed,blocked,legacyBlocked,adopted,adoptionPending,adoptionPresentPending}),'EX',60);return;
  }}
  const due=[];for(const record of candidates){try{if(record.session.accessMode==='exempt'&&!record.session.resetRequired&&await readDeviceExemption(record.session))continue;due.push(record);}catch{blocked++;}}
  if(due.length){
   const connection=await resolveConnection('UNIFI');let rollingTurns=0;
   for(const site of configuredHotspotSites(connection)){
    const siteDue=due.filter(r=>r.session.connectionId===connection.id&&r.session.site===site);if(!siteDue.length)continue;
    const client=hotspotClient(connection,site);
    const [wlans,record,stations]=await Promise.all([readHotspotWlans(client),prisma.systemSetting.findUnique({where:{key:hotspotOwnershipKey(connection.id,site)}}),siteStations(connection.id,site,client)]);
    const online=new Set(stations.map(station=>normalizeMac(station.mac)));
    const recent=(r:(typeof siteDue)[number])=>Math.max(r.session.expiresAt,r.session.resetQueuedAt??0)>=Date.now()-120000;
    const allForeground=siteDue.filter(r=>r.session.state!=='revoked'&&(online.has(r.session.mac)||recent(r)));
    const pulses=rollingWorkResetEnabled()?await readBlockingGuestPulses(connection.id,site):[];
    const apTurns=new Set(pulses.flatMap(p=>p.association?[normalizeMac(p.association.apMac)]:[]));
    const unknownPulse=pulses.some(p=>!p.association);
    const selectTurn=(r:(typeof siteDue)[number])=>{const ap=normalizeMac(stations.find(s=>normalizeMac(s.mac)===r.session.mac)?.ap_mac??r.session.apMac);if(unknownPulse||rollingTurns>=4||apTurns.has(ap))return false;apTurns.add(ap);rollingTurns++;return true;};
    const foreground=rollingWorkResetEnabled()?allForeground.sort((a,b)=>(a.session.workResetAt??a.session.expiresAt)-(b.session.workResetAt??b.session.expiresAt)||a.key.localeCompare(b.key)).filter(selectTurn):allForeground;
    const offline=siteDue.filter(r=>r.session.state!=='revoked'&&!online.has(r.session.mac)&&!recent(r));
    const cursorScope=connection.id+':'+site;
    const backgroundCandidates=[...cleanupBatch(cursorScope+':offline',offline.filter(r=>r.session.state!=='waiting')),...cleanupBatch(cursorScope+':waiting',offline.filter(r=>r.session.state==='waiting')),...cleanupBatch(cursorScope+':cache',siteDue.filter(r=>r.session.state==='revoked'))];
    const background=rollingWorkResetEnabled()?backgroundCandidates.filter(r=>r.session.state==='revoked'||selectTurn(r)):backgroundCandidates;
    deferred+=siteDue.length-foreground.length-background.length;
    const ownership=parseHotspotOwnership(record?.value);
    const processRecord=async({key,session:snapshot}:(typeof siteDue)[number]):Promise<void>=>{
     let session=snapshot;
     if(session.accessMode==='exempt'&&!session.resetRequired){
      try{
       const stations=controllerRows(await client.siteRequest('stat/sta'));const live=stations.filter(s=>normalizeMac(s.mac)===session.mac);
       if(live.length>1){blocked++;return;}
       if(live.length===1){
        const station=live[0],ssid=normalizeSsid(station.essid??station.ssid),apMac=normalizeMac(station.ap_mac);
        if(station.is_wired!==false||!validMac(apMac)){blocked++;return;}
        const campaigns=await effectiveHotspotCampaigns();
        const targets=wlans.filter(w=>ownership?.connectionId===connection.id&&ownership.site===site&&ownership.wlans.some(o=>o.wlanId===w._id)&&w.is_guest===true&&wlanName(w)===ssid&&matchCampaign(w,wlans,campaigns,site,new Date(),configuredHotspotSites(connection)[0]));
        if(targets.length!==1){blocked++;return;}
        const target=targets[0],campaign=matchCampaign(target,wlans,campaigns,site,new Date(),configuredHotspotSites(connection)[0])!;
        const context={mac:session.mac,ssid,apMac,unifiSite:site};
        const moved=await retargetExemptSession(key,session,{...session,campaignId:campaign.id,wlanId:target._id,ssid,apMac},async()=>{
         const fresh=validGuestClient(context,controllerRows(await client.siteRequest('stat/sta')),site);
         if((fresh.wlanconf_id??fresh.wlan_id)&&(fresh.wlanconf_id??fresh.wlan_id)!==target._id)throw Error('WLAN changed');return fresh;
        });
        if(!moved)return;session=moved;
       }
      }catch{failed++;failureStages.retarget++;return;}
     }
     const wlan=wlans.find(w=>w._id===session.wlanId);
     const relinquished=ownership&&ownership.connectionId===connection.id&&ownership.site===site&&!ownership.wlans.some(w=>w.wlanId===session.wlanId);
     if(key===sessionKey(session)&&relinquished&&(!wlan||wlan.is_guest===false)){
      try{await releaseTimedGuest(key,session);released++;}catch{failed++;failureStages.release++;}return;
     }
     if(key!==sessionKey(session)||!ownership||ownership.connectionId!==connection.id||ownership.site!==site||!ownership.wlans.some(w=>w.wlanId===session.wlanId)||!wlan||!isOpenWlan(wlan)||wlan.is_guest!==true||wlanName(wlan)!==normalizeSsid(session.ssid)){if(key===sessionKey(session)&&!online.has(session.mac)&&!recent({key,session}))legacyBlocked++;else blocked++;return;}
     try{const status=await expireTimedGuest(key,client,session);if(status==='revoked')revoked++;else if(status==='waiting')waiting++;else if(status==='skipped')blocked++;}catch(error){if(error instanceof CampaignHotspotError&&error.status===409){deferred++;return;}failed++;failureReasons[sessionFailureReason(error)]++;const stage=(error as {sessionStage?:unknown})?.sessionStage;const operation=typeof stage==='string'&&['native-revoke','native-readback','cache-cleanup','reconnect'].includes(stage)?stage as keyof typeof failureStages:'expire';failureStages[operation]++;}
    };
    // MAC leases remain inside the operations; distinct live clients must not
    // wait for a serial chain of AP SSH reads at a shared session boundary.
    let next=0;
    const workers=await Promise.allSettled(Array.from({length:Math.min(4,foreground.length)},async()=>{
     while(next<foreground.length)await processRecord(foreground[next++]);
    }));
    const rejected=workers.find(result=>result.status==='rejected');
    if(rejected?.status==='rejected')throw rejected.reason;
    for(const item of background)await processRecord(item);
   }
   legacyBlocked+=due.filter(r=>r.session.connectionId!==connection.id||!configuredHotspotSites(connection).includes(r.session.site)).length;
  }
  await redis.set(CAMPAIGN_SESSION_STATUS_KEY,JSON.stringify({status:blocked||legacyBlocked||failed?'needs-attention':'healthy',lastRunAt:new Date().toISOString(),revoked,released,waiting,blocked,legacyBlocked,failed,authorizing,deferred,queuePending:queue.length,queueOldestAt,queueOldestAgeMs:queueOldestAt===null?0:Date.now()-queueOldestAt,adopted,adoptionPending,adoptionPresentPending,failureStages,failureReasons}),'EX',60);
 }catch{await redis.set(CAMPAIGN_SESSION_STATUS_KEY,JSON.stringify({status:'error',lastRunAt:new Date().toISOString(),error:'Không thể xử lý hết hạn phiên WiFi; sẽ thử lại.'}),'EX',60).catch(()=>{});}
}
const state=globalThis as unknown as {campaignSessionTimer?:ReturnType<typeof setTimeout>};
export function startCampaignSessionWorker(intervalMs=5000):void {
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||process.env.APP_SERVER_MODE!=='backend'||state.campaignSessionTimer)return;
 const tick=async()=>{try{await runCampaignSessionTick();}finally{state.campaignSessionTimer=setTimeout(()=>{void tick();},intervalMs);state.campaignSessionTimer.unref?.();}};
 state.campaignSessionTimer=setTimeout(()=>{void tick();},1000);state.campaignSessionTimer.unref?.();
}
