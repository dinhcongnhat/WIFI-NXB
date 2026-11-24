import {registerSharedCacheReset} from './shared-cache-registry';
import {rollingWorkResetEnabled} from './campaign-session-policy';
import type {CampaignGuestSession,CampaignSessionScope} from './campaign-sessions';
import {type CampaignSessionPolicy,previousWorkSessionBoundary,workSessionDeadline,readSessionPolicyConfig,sessionPolicyKey,SESSION_PREFIX} from './campaign-session-policy';
import {normalizeMac,normalizeSsid,validMac,validGuestClient,hotspotOwnershipKey,parseHotspotOwnership,matchCampaign,GuestClientPendingError,CampaignHotspotError} from './campaign-hotspot-policy';
import {readAssociationHints} from './unifi-association-hints';
import {stationFromApSnapshot,readUnifiPortalAssociation,PORTAL_AP_DEADLINE_MS} from './unifi-portal-association';
import {CAPPORT_ORIGIN,resolveCapportSource,uniqueCapportStation,verifyCapportLease,type CapportEnvironment} from './capport-identity';
import {meetingAttendanceComplete} from '@/lib/attendance/meeting-access-policy';
import {gatewayForIp,isHotspotHostBypassed,readHotspotSession} from './hotspot-gateway';
export interface CapportEvidence {
 scope:CampaignSessionScope;campaignEnd:number;controllerAuthorized:boolean;apAuthorized:boolean;
 session:(CampaignGuestSession & {roamingResetEpoch?:string;roamingPending?:boolean})|null;
 policy:CampaignSessionPolicy;resetEpoch:string;resetAt:number|null;exempt:boolean;nativeEnd?:number;attendancePermitted?:boolean;
}
export interface CapportState {captive:boolean;'user-portal-url':string;'seconds-remaining'?:number;'can-extend-session'?:boolean}
/** Read-only projection. Neither reporting nor polling may create, resume, renew or revoke a grant. */
export function capportState(e:CapportEvidence,now=Date.now()):CapportState{
 const url=new URL('/portal',CAPPORT_ORIGIN);
 for(const [key,value] of Object.entries({mac:e.scope.mac,ssid:e.scope.ssid,apMac:e.scope.apMac,unifiSite:e.scope.site}))url.searchParams.set(key,value);
 const result:CapportState={captive:true,'user-portal-url':url.href},s=e.session;
 if(e.attendancePermitted===false)return result;
 if(!s||s.version!==1||s.state!=='active'||s.resetRequired||s.roamingPending||(s.authorizationPendingUntil??0)>now||!e.controllerAuthorized||!e.apAuthorized)return result;
 if(['connectionId','site','campaignId','wlanId'].some(k=>s[k as keyof CampaignSessionScope]!==e.scope[k as keyof CampaignSessionScope])||normalizeMac(s.mac)!==e.scope.mac||normalizeSsid(s.ssid)!==normalizeSsid(e.scope.ssid))return result;
 if(!Number.isFinite(s.authorizedAt)||s.authorizedAt>now||!Number.isFinite(s.expiresAt)||e.exempt!==(s.accessMode==='exempt'))return result;
 // Older grants have no persisted epoch; their authorization time must follow every applicable reset fence.
 const legacyWorkStale=e.policy.workSessionEnabled&&!rollingWorkResetEnabled()&&s.authorizedAt<Math.max(e.policy.workSessionEnabledAt!,previousWorkSessionBoundary(now));
 const epochStale=s.authorizationResetEpoch!==undefined?s.authorizationResetEpoch!==e.resetEpoch:legacyWorkStale;
 if((!e.exempt&&(epochStale||(s.roamingResetEpoch!==undefined&&s.roamingResetEpoch!==e.resetEpoch)))||(e.resetAt!==null&&(!Number.isFinite(e.resetAt)||e.resetAt>=s.authorizedAt)))return result;
 const nativeEnd=Math.min(s.nativeExpiresAt??Infinity,e.nativeEnd??Infinity);
 if(!Number.isFinite(nativeEnd))return result;
 const deadline=Math.min(workSessionDeadline(s,e.policy),e.exempt?Infinity:e.campaignEnd,nativeEnd);
 const seconds=Math.floor((deadline-now)/1000);
 if(!Number.isFinite(seconds)||seconds<1)return result;
 // Active discovery bypasses to the destination; no early renewal flow exists.
 // Do not promise OS clients an extension that the Portal cannot yet perform.
 return {...result,captive:false,'seconds-remaining':seconds,'can-extend-session':false};
}
/** Drain parallel reads before returning an error; failed polls leave no detached controller reads. */
async function settled<const T extends readonly unknown[]>(values:T):Promise<{[K in keyof T]:Awaited<T[K]>}>{
 const results=await Promise.allSettled(values);
 const failure=results.find(r=>r.status==='rejected');
 if(failure?.status==='rejected')throw failure.reason;
 return results.map(r=>(r as PromiseFulfilledResult<unknown>).value) as {[K in keyof T]:Awaited<T[K]>};
}
const unavailable=()=>new Error('CAPPORT unavailable');
/** A new arrival needs a few seconds before the controller lists it. Measured
 * 17/11/2026: with a 3.5 s budget iPhones received 503, probed HTTP but did NOT
 * open the login sheet ("No Internet"); a later 200 opened it at once. iOS with
 * DHCP option 114 relies on this answer, so wait for real evidence (~9 s max). */
export const CAPPORT_ARRIVAL_BUDGET_MS=9000;
/** Upper bound for any CAPPORT answer, including a single slow evidence read. */
export const CAPPORT_RESPONSE_BUDGET_MS=9500;
/** One DHCP table read serves every concurrent CAPPORT request for 2s. */
const LEASE_CACHE_MS=2000;
const leaseReads=new Map<string,{at:number;value:Promise<unknown>}>();
export function readRouterLeases(routerId:string,load:()=>Promise<unknown>):Promise<unknown>{
 const current=leaseReads.get(routerId);
 if(current&&Date.now()-current.at<LEASE_CACHE_MS)return current.value;
 const entry={at:Date.now(),value:load()};
 leaseReads.set(routerId,entry);
 entry.value.catch(()=>{if(leaseReads.get(routerId)===entry)leaseReads.delete(routerId);});
 return entry.value;
}
export function clearCapportLeaseCache():void{leaseReads.clear();}
registerSharedCacheReset(clearCapportLeaseCache);
// DHCP is authoritative for a bound MAC/IP. An AP's telemetry can learn the IP
// after the radio associates; a different nonempty IP remains a real conflict.
const pendingCachedIp=(ip:unknown)=>ip===undefined||ip===null||ip===''||ip==='0.0.0.0';
/** Saved defaults only: resolveConnection's legacy import is intentionally unavailable to this GET. */
async function savedConnection(provider:'UNIFI'|'MIKROTIK',prisma:typeof import('@/lib/prisma')['prisma'],decryptCredentials:typeof import('./secrets')['decryptCredentials']){
 const rows=await prisma.networkConnection.findMany({where:{provider,isDefault:true}});
 if(rows.length!==1)throw unavailable();
 const row=rows[0];return {...row,provider,config:(row.config??{}) as Record<string,unknown>,credentials:decryptCredentials(row.encryptedCredentials)};
}
/** Fresh controller + DHCP + authenticated, pre-pinned AP evidence on an owned campaign WLAN. */
export async function readCapportEvidence(source:string):Promise<CapportEvidence>{
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true')throw unavailable();
 const started=Date.now(),requestSignal=AbortSignal.timeout(15000);const checkpoint=()=>{requestSignal.throwIfAborted();if(Date.now()-started>15000)throw unavailable();};
 const [{prisma},hotspot,{MikrotikClient},{readManagedApSnapshot},{campaignResetEpoch,campaignResetKey},{readDeviceExemption},{decryptCredentials}]=await settled([
  import('@/lib/prisma'),import('./campaign-hotspot'),import('@/lib/mikrotik'),import('./ap-ssh'),import('./campaign-reset-policy'),import('./unifi-exempt-store'),import('./secrets')]);
 const [connection,router,campaigns]=await settled([savedConnection('UNIFI',prisma,decryptCredentials),savedConnection('MIKROTIK',prisma,decryptCredentials),hotspot.effectiveHotspotCampaigns()]);checkpoint();
 if([connection.baseUrl,router.baseUrl].some(base=>new URL(base).hostname===source))throw unavailable();
 const sites=hotspot.configuredHotspotSites(connection);if(sites.length>8)throw unavailable();
 const routerClient=new MikrotikClient({host:router.baseUrl,username:router.username||'',password:router.credentials.password||'',timeoutMs:5000,allowInsecure:router.config.allowInsecure===true});
 const [siteEvidence,leases]=await settled([
  settled(sites.map(async site=>{const client=hotspot.hotspotClient(connection,site,requestSignal);const [stations,devices,settings,wlans]=await settled([client.siteRequest('stat/sta').then(hotspot.controllerRows),client.siteRequest('stat/device').then(hotspot.controllerRows),client.siteRequest('get/setting').then(hotspot.controllerRows),hotspot.readHotspotWlans(client)]);return {site,client,stations,devices,settings,wlans};})),
  readRouterLeases(router.id,()=>routerClient.rawGet('/ip/dhcp-server/lease'))]);checkpoint();
 if(siteEvidence.some(site=>site.devices.some(d=>d.ip===source)))throw unavailable();
 let station:Record<string,unknown>;
 let discoveredOwner:(typeof siteEvidence)[number]|undefined,discoveredApStation:Record<string,unknown>|undefined;
 try{station=uniqueCapportStation(siteEvidence.flatMap(s=>s.stations),source);}
 catch(error){
  // A native revoke can remove stat/sta before the device discovers captivity.
  // A sealed transport source plus a bound router lease can identify an already
  // expired ledger for NEGATIVE discovery only. Never infer open access here.
  if(!Array.isArray(leases))throw error;
  const bindings=(leases as Record<string,unknown>[]).filter(l=>(l['active-address']||l.address)===source);
  if(bindings.length!==1)throw error;
  const leaseMac=normalizeMac(bindings[0]['active-mac-address']||bindings[0]['mac-address']);
  if(!validMac(leaseMac)||(parseInt(leaseMac.slice(0,2),16)&1)!==0)throw error;
  verifyCapportLease(leases,source,leaseMac,process.env.CAPPORT_DHCP_SERVER);
  // An old timestamp is a location hint only, never proof of current presence.
  // Conflicting/duplicate/wired identities still fail before contacting an AP.
  const reported=siteEvidence.flatMap(owner=>owner.stations.filter(s=>s.ip===source||normalizeMac(s.mac)===leaseMac).map(station=>({owner,station})));
  if(reported.length){
   if(reported.length!==1)throw error;
   const {owner,station:old}=reported[0],seen=old.last_seen,ssid=normalizeSsid(old.essid??old.ssid),wlanId=old.wlanconf_id??old.wlan_id;
   if((!pendingCachedIp(old.ip)&&old.ip!==source)||normalizeMac(old.mac)!==leaseMac||old.is_wired!==false||old.is_guest===false||typeof seen!=='number'||!Number.isFinite(seen)||(!pendingCachedIp(old.ip)&&seen*1000>=Date.now()-120000)||typeof wlanId!=='string'||!owner.wlans.some(w=>w._id===wlanId&&w.is_guest===true&&normalizeSsid(w.ssid??w.name)===ssid))throw error;
   const context={mac:leaseMac,apMac:normalizeMac(old.ap_mac),ssid,unifiSite:owner.site};
   discoveredApStation=await readUnifiPortalAssociation(owner.client,connection.id,context,wlanId,owner.stations,true,true);checkpoint();
   if(!pendingCachedIp(discoveredApStation.ip)&&discoveredApStation.ip!==source)throw error;
   station={...discoveredApStation,ip:source,last_seen:Date.now()/1000,apControlVerified:true};discoveredOwner=owner;
  }else{
  // Controller can omit an unauthenticated arrival altogether. An old ledger's
  // AP is not its current location: use the fleet index ONLY to select where to
  // obtain fresh, pinned radio evidence for this bound DHCP identity.
  const locations=await settled(siteEvidence.map(async owner=>({owner,hints:await readAssociationHints(connection.id,owner.site,leaseMac)})));checkpoint();
  // A brand-new arrival (no stat/sta row, no hint) is NOT guessed onto any AP:
  // a wrong guess sent every NXBST-2026 arrival to the meeting AP (17/11/2026).
  // The arrival budget retries until the controller lists the station.
  const scopes=locations.flatMap(({owner,hints})=>Array.from(new Set(hints.map(h=>JSON.stringify([h.ssid,h.wlanId])))).map(key=>({owner,hint:hints.find(h=>JSON.stringify([h.ssid,h.wlanId])===key)!})));
  if(scopes.length>1)throw error;
  if(scopes.length===1){
   const {owner,hint}=scopes[0];
   if(!owner.wlans.some(w=>w._id===hint.wlanId&&w.is_guest===true&&normalizeSsid(w.ssid??w.name)===normalizeSsid(hint.ssid)))throw error;
   const context={mac:leaseMac,apMac:hint.apMac,ssid:hint.ssid,unifiSite:owner.site};
   discoveredApStation=await readUnifiPortalAssociation(owner.client,connection.id,context,hint.wlanId,owner.stations,true,true);checkpoint();
   if(!pendingCachedIp(discoveredApStation.ip)&&discoveredApStation.ip!==source)throw error;
   station={...discoveredApStation,ip:source,last_seen:Date.now()/1000,apControlVerified:true};discoveredOwner=owner;
  }else{
  const native=await settled(siteEvidence.map(owner=>owner.client.siteRequest('stat/guest').then(hotspot.controllerRows)));checkpoint();
  if(native.some(rows=>rows.some(g=>normalizeMac(g.mac)===leaseMac&&g.expired===false)))throw error;
  const fallbacks:CapportEvidence[]=[];
  for(const owner of siteEvidence){
   const key=`${SESSION_PREFIX}${connection.id}:${owner.site}:${leaseMac}`,row=await prisma.systemSetting.findUnique({where:{key}});
   const session=row?.value as unknown as CapportEvidence['session'];
   if(!session)continue;
   if(session.version!==1||!['revoked','waiting','pending'].includes(session.state)||session.accessMode||session.connectionId!==connection.id||session.site!==owner.site||normalizeMac(session.mac)!==leaseMac||!validMac(normalizeMac(session.apMac))||!Number.isFinite(session.authorizedAt)||session.authorizedAt>Date.now()||!Number.isFinite(session.expiresAt)||session.expiresAt>Date.now())throw error;
   const wlans=owner.wlans.filter(w=>w._id===session.wlanId&&w.is_guest===true&&normalizeSsid(w.ssid??w.name)===normalizeSsid(session.ssid));
   if(wlans.length!==1)throw error;
   const campaign=matchCampaign(wlans[0],owner.wlans,campaigns,owner.site,new Date(),sites[0]);
   if(!campaign||campaign.id!==session.campaignId)throw error;
   const ownership=parseHotspotOwnership((await prisma.systemSetting.findUnique({where:{key:hotspotOwnershipKey(connection.id,owner.site)}}))?.value);
   if(!ownership||ownership.connectionId!==connection.id||ownership.site!==owner.site||!ownership.wlans.some(w=>w.wlanId===session.wlanId))throw error;
   const portal=owner.settings.filter(s=>s.key==='guest_access');
   if(portal.length!==1||portal[0].portal_enabled!==true||portal[0].auth!=='custom'||!process.env.UNIFI_PORTAL_SERVER||portal[0].custom_ip!==process.env.UNIFI_PORTAL_SERVER)throw error;
   const scope={connectionId:connection.id,site:owner.site,campaignId:session.campaignId,wlanId:session.wlanId,ssid:session.ssid,mac:leaseMac,apMac:normalizeMac(session.apMac)};
   if(await readDeviceExemption(scope))throw error;
   const latest=await prisma.systemSetting.findUnique({where:{key}});checkpoint();
   if(JSON.stringify(latest?.value)!==JSON.stringify(row?.value))throw error;
   // capportState returns early for this expired, non-active session. No
   // seconds-remaining, native grant or other client's data is exposed.
   fallbacks.push({scope,campaignEnd:new Date(campaign.endTime).getTime(),controllerAuthorized:false,apAuthorized:false,session,policy:readSessionPolicyConfig(undefined),resetEpoch:'',resetAt:null,exempt:false});
  }
  if(!fallbacks.length)throw new GuestClientPendingError();
  if(fallbacks.length!==1)throw error;
  return fallbacks[0];
  }
  }
 }
 const owner=discoveredOwner??siteEvidence.find(s=>s.stations.includes(station))!;
 const mac=normalizeMac(station.mac),apMac=normalizeMac(station.ap_mac),ssid=normalizeSsid(station.essid??station.ssid),wlanId=station.wlanconf_id??station.wlan_id;
 if(!validMac(apMac)||typeof wlanId!=='string')throw unavailable();
 const context={mac,apMac,ssid,unifiSite:owner.site};validGuestClient(context,discoveredOwner?[station]:owner.stations,owner.site);
 const wlans=owner.wlans.filter(w=>w._id===wlanId&&(w.is_guest===true||w.isGuest===true)&&normalizeSsid(w.ssid??w.name)===ssid);
 if(wlans.length!==1)throw unavailable();
 const campaign=matchCampaign(wlans[0],owner.wlans,campaigns,owner.site,new Date(),sites[0]);if(!campaign)throw unavailable();
 const ownershipKey=hotspotOwnershipKey(connection.id,owner.site),ownershipRow=await prisma.systemSetting.findUnique({where:{key:ownershipKey}}),ownership=parseHotspotOwnership(ownershipRow?.value);
 if(!ownership||ownership.connectionId!==connection.id||ownership.site!==owner.site||!ownership.wlans.some(w=>w.wlanId===wlanId))throw unavailable();
 const portal=owner.settings.filter(s=>s.key==='guest_access');
 if(portal.length!==1||portal[0].portal_enabled!==true||portal[0].auth!=='custom'||!process.env.UNIFI_PORTAL_SERVER||portal[0].custom_ip!==process.env.UNIFI_PORTAL_SERVER)throw unavailable();
 verifyCapportLease(leases,source,mac,process.env.CAPPORT_DHCP_SERVER);
 const aps=owner.devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===apMac),mgmt=owner.settings.filter(s=>s.key==='mgmt');
 if(mgmt.length!==1)throw unavailable();
 const pin=await prisma.systemSetting.findUnique({where:{key:`unifi:ap-host:${connection.id}:${owner.site}:${apMac}`}});
 const pinned=/^[a-f\d]{64}$/.test(String((pin?.value as {sha256?:unknown})?.sha256??''));
 checkpoint();
 let scope={connectionId:connection.id,site:owner.site,campaignId:campaign.id,wlanId,ssid,mac,apMac};
 let attendancePermitted=true;
 if('meetingSessionId' in campaign){
  try{
   const registration=await prisma.attendanceRegistration.findFirst({where:{sessionId:campaign.meetingSessionId,primaryMac:mac},select:{status:true}});
   attendancePermitted=meetingAttendanceComplete(registration?.status);
  }catch(error){
   // Negative-only failure handling: keep the OS captive and make the form reachable.
   attendancePermitted=false;
   console.warn('[capport] Attendance status unavailable; keeping managed meeting client captive',campaign.meetingSessionId,error instanceof Error?error.message:'Database unavailable');
  }
  if(!attendancePermitted)return {scope,campaignEnd:new Date(campaign.endTime).getTime(),controllerAuthorized:false,apAuthorized:false,session:null,
   policy:readSessionPolicyConfig(undefined),resetEpoch:'',resetAt:null,exempt:false,attendancePermitted:false};
 }
 const [sessionRow,policyRow,resetRow,resetEpoch,exempt,guests]=await settled([
  prisma.systemSetting.findUnique({where:{key:`${SESSION_PREFIX}${connection.id}:${owner.site}:${mac}`}}),
  prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(campaign.id)}}),prisma.systemSetting.findUnique({where:{key:campaignResetKey(campaign.id)}}),campaignResetEpoch(prisma,campaign.id,mac),readDeviceExemption(scope),owner.client.siteRequest('stat/guest').then(hotspot.controllerRows)]);checkpoint();
 const grants=guests.filter(g=>normalizeMac(g.mac)===mac&&g.expired===false);
 const nativeEnd=grants.length===1&&typeof grants[0].end==='number'&&Number.isFinite(grants[0].end)?grants[0].end*1000:undefined;
 const unchanged=async()=>{
 const [latest,finalEpoch]=await settled([prisma.systemSetting.findUnique({where:{key:`${SESSION_PREFIX}${connection.id}:${owner.site}:${mac}`}}),campaignResetEpoch(prisma,campaign.id,mac)]);checkpoint();
 if(finalEpoch!==resetEpoch||JSON.stringify(latest?.value)!==JSON.stringify(sessionRow?.value))throw unavailable();
 };
 const evidence:CapportEvidence={scope,campaignEnd:new Date(campaign.endTime).getTime(),controllerAuthorized:station.authorized===true&&grants.length===1,apAuthorized:false,session:(sessionRow?.value??null) as unknown as CapportEvidence['session'],policy:readSessionPolicyConfig(policyRow?.value),resetEpoch,resetAt:resetRow?Number((resetRow.value as {resetAt?:unknown})?.resetAt):null,exempt:!!exempt,nativeEnd,attendancePermitted};
 // If even a fully forwarding AP cannot make this session valid, return the
 // verified guest's login hint immediately. Discovery never grants access.
 // A positive Internet claim still requires fresh pinned radio/forwarding proof.
 if(!discoveredApStation&&aps.length===1&&pinned&&capportState({...evidence,apAuthorized:true}).captive){await unchanged();return evidence;}
 let apStation=discoveredApStation;
 if(!apStation){
  const hints=await readAssociationHints(connection.id,owner.site,mac);
  const alternative=hints.some(h=>h.apMac!==apMac&&h.wlanId===wlanId&&normalizeSsid(h.ssid)===ssid);
  if(aps.length!==1||!pinned){
   if(!alternative)throw unavailable();
   apStation=await readUnifiPortalAssociation(owner.client,connection.id,context,wlanId,owner.stations,true,true);checkpoint();
  }else try{
  const snapshot=await readManagedApSnapshot({connectionId:connection.id,site:owner.site,apMac,requirePinned:true,deadlineMs:PORTAL_AP_DEADLINE_MS,stationMac:mac,host:String(aps[0].ip),username:String(mgmt[0].x_ssh_username??mgmt[0].ssh_username??''),password:String(mgmt[0].x_ssh_password??mgmt[0].ssh_password??'')});checkpoint();
  if(!Array.isArray((snapshot as Record<string,unknown>)?.guestAuthorizedMacs))throw unavailable();
  apStation=stationFromApSnapshot(snapshot,context,wlanId,aps[0].vap_table);
  }catch(error){
   if(!(error instanceof GuestClientPendingError)&&(!alternative||error instanceof CampaignHotspotError))throw error;
   apStation=await readUnifiPortalAssociation(owner.client,connection.id,context,wlanId,owner.stations,true,true);checkpoint();
  }
 }
 if(!pendingCachedIp(apStation.ip)&&apStation.ip!==source)throw unavailable();
 const verifiedAp=normalizeMac(apStation.ap_mac),verifiedPin=verifiedAp===apMac?pin:await prisma.systemSetting.findUnique({where:{key:`unifi:ap-host:${connection.id}:${owner.site}:${verifiedAp}`}});
 if(!owner.devices.some(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===verifiedAp)||!/^[a-f\d]{64}$/.test(String((verifiedPin?.value as {sha256?:unknown})?.sha256??'')))throw unavailable();
 scope={...scope,apMac:normalizeMac(apStation.ap_mac)};
 await unchanged();
 return {...evidence,scope,apAuthorized:apStation.authorized===true};
}
/** Any ordinary (non-gateway) campaign still enforced by the UniFi guest portal? */
async function unifiGuestCampaignsActive():Promise<boolean>{
 try{const {effectiveHotspotCampaigns}=await import('./campaign-hotspot');return (await effectiveHotspotCampaigns()).length>0;}
 catch{return true;} // unknown -> keep the full UniFi evidence path
}
export async function handleCapportRequest(request:Request,options:{env?:CapportEnvironment;readEvidence?:(source:string)=>Promise<CapportEvidence>;now?:()=>number;unifiGuestActive?:()=>Promise<boolean>}={}):Promise<Response>{
 const headers={'Content-Type':'application/captive+json','Cache-Control':'private, no-store, no-cache, max-age=0, must-revalidate',Pragma:'no-cache',Expires:'0','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
 try{
  const env=options.env??process.env;
  // MikroTik Hotspot gateway networks: the router is the enforcement point, so its
  // active table alone answers. One REST read; no controller, AP or retry loop.
  const gateway=gatewayForIp(request.headers.get('x-capport-client-ip'),env);
  if(gateway){
   const gatewaySource=resolveCapportSource(request,{...env,CAPPORT_CLIENT_CIDRS:gateway.cidr});
   const {resumeGatewaySession}=await import('./hotspot-gateway-sessions');
   // Roaming / IP change / router reboot with consent still valid: resume, never re-prompt.
   const active=await readHotspotSession(gatewaySource,gateway)??(await resumeGatewaySession(gatewaySource,gateway).catch(()=>false)?await readHotspotSession(gatewaySource,gateway):null);
   const portal=new URL('/portal',CAPPORT_ORIGIN);portal.searchParams.set('gw','1');
   const state:CapportState=active?{captive:false,'user-portal-url':portal.href,...(active.secondsLeft?{'seconds-remaining':active.secondsLeft}:{}),'can-extend-session':false}
    :await isHotspotHostBypassed(gatewaySource,gateway)?{captive:false,'user-portal-url':portal.href}:{captive:true,'user-portal-url':portal.href};
   return new Response(JSON.stringify(state),{status:200,headers});
  }
  const source=resolveCapportSource(request,env);
  // No UniFi guest campaign left (guests are on MikroTik Hotspot VLANs): a non-gateway
  // client (staff LAN) is never behind a portal. Answer at once instead of running the
  // UniFi evidence path into a 4-9 s 503. Rollback to UniFi re-enables the old path.
  const unifiActive=options.unifiGuestActive??(options.readEvidence?async()=>true:unifiGuestCampaignsActive);
  if(!await unifiActive())return new Response(JSON.stringify({captive:false,'user-portal-url':new URL('/portal',CAPPORT_ORIGIN).href} satisfies CapportState),{status:200,headers});
  // A DHCP ACK can precede the controller inform, and roaming briefly leaves
  // overlapping AP associations. Re-read every identity/grant fence; never use
  // stale success, guess an identity, or perform authorization from this GET.
  const read=options.readEvidence??readCapportEvidence,started=Date.now();
  let evidence:CapportEvidence;
  for(let attempt=0;;attempt++){
   try{
    // Hard response deadline: a stale or sleeping station can make one read walk
    // several APs/switches for >10 s. The OS gives up first, so answer 503 within
    // budget and let it fall back to the HTTP probe (redirected to the Portal).
    // The detached read is read-only and bounded by its own transport deadlines.
    const remaining=CAPPORT_RESPONSE_BUDGET_MS-(Date.now()-started);
    if(remaining<=0)throw unavailable();
    const pending=read(source);pending.catch(()=>{});
    let timer:ReturnType<typeof setTimeout>|undefined;
    evidence=await Promise.race([pending,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(unavailable()),remaining);})]).finally(()=>clearTimeout(timer));
    break;
   }
   catch(error){
    const arrival=error instanceof GuestClientPendingError;
    const delay=attempt===0?150:attempt===1?350:1000;
    // Slow/offline dependencies already consumed the join-time budget. Do not
    // multiply their existing transport timeout or launch overlapping reads.
    if(arrival?(attempt>=12||Date.now()-started+delay>CAPPORT_ARRIVAL_BUDGET_MS):(attempt>=2||Date.now()-started+delay>2500))throw error;
    await new Promise(resolve=>setTimeout(resolve,delay));
   }
  }
  return new Response(JSON.stringify(capportState(evidence,(options.now??Date.now)())),{status:200,headers});
 }catch{return new Response(JSON.stringify({error:'Captive portal status temporarily unavailable'}),{status:503,headers:{...headers,'Retry-After':'5'}});}
}
