import {normalizeSsid,validMac} from './campaign-hotspot-policy';
import {matchesGuestVap} from './unifi-vap-identity';
import {readManagedApSnapshot} from '@/lib/network/ap-ssh';
import {readPortalFdbAttachment,type FdbApAttachment} from './portal-fdb-attachment';
import {readAssociationHints} from './unifi-association-hints';
import {CampaignHotspotError,GuestClientPendingError,normalizeMac,validGuestClient,type GuestContext} from './campaign-hotspot-policy';
// Busy APs were measured at >3 seconds for identity + radio evidence alone.
export const PORTAL_AP_DEADLINE_MS=5000;
interface Controller {siteRequest(path:string):Promise<unknown>}
const rows=(response:unknown):Record<string,any>[]=>{
 const data=(response as {data?:unknown})?.data;
 if(!Array.isArray(data)||data.some(row=>!row||typeof row!=='object'))throw new CampaignHotspotError('Invalid UniFi association response',502);
 return data;
};
/** An AP redirect is only a hint: the AP must independently attest this MAC on this exact WLAN. */
export function stationFromApSnapshot(snapshot:unknown,context:GuestContext,wlanId:string,controllerVaps?:unknown):Record<string,unknown>{
 const dump=snapshot as Record<string,any>;
 if(!dump||normalizeMac(dump.mac)!==normalizeMac(context.apMac)||!Array.isArray(dump.vap_table))throw new CampaignHotspotError('AP identity does not match the WiFi connection',502);
 const matches=dump.vap_table.flatMap((vap:Record<string,any>)=>Array.isArray(vap.sta_table)?vap.sta_table.filter((s:Record<string,any>)=>normalizeMac(s.mac)===normalizeMac(context.mac)).map((station:Record<string,any>)=>({vap,station})):[]);
 if(!matches.length)throw new GuestClientPendingError();
 for(const {vap} of matches)if(!matchesGuestVap(vap,wlanId,controllerVaps)||normalizeSsid(vap.essid)!==normalizeSsid(context.ssid)||vap.up!==true||vap.state!=='RUN')throw new CampaignHotspotError('Live AP association does not match the campaign WLAN');
 const ips=Array.from(new Set(matches.map(({station})=>station.ip).filter(ip=>typeof ip==='string'&&ip)));
 if(matches.length>1){
  // Older dual-band APs retain the same station on both radio control sockets.
  // Guest enforcement is MAC/AP scoped. Coalesce distinct radios only when all
  // attest the exact same WLAN and IP; never hide a conflicting identity.
  const bssids=matches.map(({vap})=>normalizeMac(vap.bssid)),names=matches.map(({vap})=>vap.name);
  if(ips.length>1||bssids.some(b=>!validMac(b))||new Set(bssids).size!==matches.length||names.some(n=>typeof n!=='string'||!/^(?:rai?|ath|wlan|wifi)[a-zA-Z0-9_.-]{1,12}$/.test(n))||new Set(names).size!==matches.length)throw new CampaignHotspotError('Ambiguous live AP association');
 }
 const {vap,station}=matches[0];
 const client=validGuestClient({...context},[{mac:station.mac,ap_mac:dump.mac,essid:vap.essid,wlanconf_id:wlanId,is_wired:false,authorized:matches.some(({station})=>station.authorized===true)&&(!Array.isArray(dump.guestAuthorizedMacs)?dump.guestAuthorizedMacs===undefined:dump.guestAuthorizedMacs.includes(normalizeMac(context.mac))),ip:ips[0]}],context.unifiSite);
 const traffic=matches.filter(({station})=>Number.isSafeInteger(station.apRxBytes)&&station.apRxBytes>=0&&Number.isSafeInteger(station.apTrafficObservedAt)&&station.apTrafficObservedAt>=Date.now()-5000&&station.apTrafficObservedAt<=Date.now()+1000);
 return {...client,...(traffic.length===1?{apRxBytes:traffic[0].station.apRxBytes,apTrafficObservedAt:traffic[0].station.apTrafficObservedAt}:{})};
}
/** The controller can lag association and grant propagation. Fresh AP evidence avoids waiting for an inform. */
export async function readUnifiPortalAssociation(client:Controller,connectionId:string,context:GuestContext,wlanId:string,initialStations?:Record<string,unknown>[],confirmOnAp=false,followRoam=false,readAttachment:(mac:string,aps:string[])=>Promise<FdbApAttachment|null>=readPortalFdbAttachment):Promise<Record<string,unknown>>{
 let live:Record<string,unknown>|undefined;
 const stations=initialStations??rows(await client.siteRequest('stat/sta'));
 if(followRoam)return readCurrentAssociation(client,connectionId,context,wlanId,stations,confirmOnAp,readAttachment);
 try{live=validGuestClient(context,stations,context.unifiSite);}
 catch(error){
  if(!(error instanceof GuestClientPendingError)){
   // An inform can still point at the old AP during a same-WLAN roam. Only fresh,
   // independently authenticated evidence from the requested AP can override it.
   const matches=stations.filter(s=>normalizeMac(s.mac)===normalizeMac(context.mac));
   const previous=matches.length===1?matches[0]:undefined;
   if(!previous||previous.is_wired!==false||normalizeSsid(previous.essid??previous.ssid)!==normalizeSsid(context.ssid)||((previous.wlanconf_id??previous.wlan_id)&&(previous.wlanconf_id??previous.wlan_id)!==wlanId)||normalizeMac(previous.ap_mac)===normalizeMac(context.apMac))throw error;
  }
 }
 if(live&&(live.wlanconf_id??live.wlan_id)&&(live.wlanconf_id??live.wlan_id)!==wlanId)throw new CampaignHotspotError('Live client WLAN does not match the campaign');
 if(live?.authorized===true&&!confirmOnAp)return live;
 let snapshot:unknown,controllerVaps:unknown;
 try{
  const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(rows),client.siteRequest('get/setting').then(rows)]);
  const aps=devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===normalizeMac(context.apMac));const mgmt=settings.find(s=>s.key==='mgmt');
  if(aps.length!==1||!mgmt)throw Error('Managed AP unavailable');
  controllerVaps=aps[0].vap_table;
  snapshot=await readManagedApSnapshot({connectionId,site:context.unifiSite,apMac:context.apMac,host:aps[0].ip,username:mgmt.x_ssh_username??mgmt.ssh_username,password:mgmt.x_ssh_password??mgmt.ssh_password,requirePinned:true,deadlineMs:PORTAL_AP_DEADLINE_MS,stationMac:context.mac});
 }catch{
  // Discovery may fall back to controller telemetry. An authorization success
  // requires AP enforcement evidence; an SSH timeout must never become success.
  if(live&&!confirmOnAp)return live;
  throw new GuestClientPendingError();
 }
 if(confirmOnAp&&!Array.isArray((snapshot as Record<string,unknown>)?.guestAuthorizedMacs))throw new GuestClientPendingError();
 return stationFromApSnapshot(snapshot,context,wlanId,controllerVaps);
}

/** A signed popup's AP is a starting hint, not a permanent attachment. Never
 * substitute a Controller hint alone: each candidate must attest the client. */
async function readCurrentAssociation(client:Controller,connectionId:string,context:GuestContext,wlanId:string,stations:Record<string,unknown>[],confirmOnAp:boolean,readAttachment:(mac:string,aps:string[])=>Promise<FdbApAttachment|null>):Promise<Record<string,unknown>>{
 const matches=stations.filter(s=>normalizeMac(s.mac)===normalizeMac(context.mac));
 if(matches.length>1)throw new CampaignHotspotError('Ambiguous live client association');
 const reported=matches[0];
 if(reported){
  validGuestClient({...context,apMac:normalizeMac(reported.ap_mac)},stations,context.unifiSite);
  if(!validMac(normalizeMac(reported.ap_mac))||reported.is_guest===false||((reported.wlanconf_id??reported.wlan_id)&&(reported.wlanconf_id??reported.wlan_id)!==wlanId))throw new CampaignHotspotError('Live client WLAN does not match the campaign');
 }
 const hints=await readAssociationHints(connectionId,context.unifiSite,context.mac);
 const candidates=Array.from(new Set([normalizeMac(context.apMac),normalizeMac(reported?.ap_mac),...hints.filter(h=>h.wlanId===wlanId&&normalizeSsid(h.ssid)===normalizeSsid(context.ssid)).map(h=>h.apMac)].filter(Boolean)));
 if(candidates.length>8)throw new GuestClientPendingError();
 const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(rows),client.siteRequest('get/setting').then(rows)]);
 const mgmt=settings.filter(s=>s.key==='mgmt');if(mgmt.length!==1)throw new GuestClientPendingError();
 const readCandidate=async(apMac:string)=>{
  const aps=devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===apMac);if(aps.length!==1)throw new GuestClientPendingError();
  const snapshot=await readManagedApSnapshot({connectionId,site:context.unifiSite,apMac,host:aps[0].ip,username:mgmt[0].x_ssh_username??mgmt[0].ssh_username,password:mgmt[0].x_ssh_password??mgmt[0].ssh_password,requirePinned:true,deadlineMs:PORTAL_AP_DEADLINE_MS,stationMac:context.mac});
  if(confirmOnAp&&!Array.isArray((snapshot as Record<string,unknown>)?.guestAuthorizedMacs))throw new GuestClientPendingError();
  return stationFromApSnapshot(snapshot,{...context,apMac},wlanId,aps[0].vap_table);
 };
 const reads=await Promise.allSettled(candidates.map(readCandidate));
 // Definite WLAN/identity conflicts cannot be hidden by a successful other read.
 for(const r of reads)if(r.status==='rejected'&&r.reason instanceof CampaignHotspotError&&!(r.reason instanceof GuestClientPendingError))throw r.reason;
 const verified=reads.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
 if(verified.length!==1){
  // FDB is a hint from pinned managed switches. It never substitutes for AP proof.
  // Re-read after the target's control socket: moving clients cannot use old port learning.
  const known=devices.filter(d=>d.type==='uap'&&d.state===1).map(d=>normalizeMac(d.mac)).filter(validMac);
  const fresh=(value:FdbApAttachment|null):value is FdbApAttachment=>!!value&&known.includes(normalizeMac(value.apMac))&&Number.isSafeInteger(value.observedAt)&&value.observedAt>=Date.now()-3000&&value.observedAt<=Date.now()+1000;
  try{
   const attachment=await readAttachment(context.mac,known);
   if(fresh(attachment)){
    const target=await readCandidate(normalizeMac(attachment.apMac)),confirmed=await readAttachment(context.mac,known);
    if(fresh(confirmed)&&normalizeMac(confirmed.apMac)===normalizeMac(attachment.apMac))return target;
   }
  }catch(error){if(error instanceof CampaignHotspotError&&!(error instanceof GuestClientPendingError))throw error;}
  console.info('[portal-association]',{outcome:'pending',mac:normalizeMac(context.mac),requestedAp:context.apMac,reportedAp:reported?.ap_mac??null,reason:verified.length?'overlapping-radios':'no-live-radio',reads:reads.map((r,i)=>({apMac:candidates[i],outcome:r.status==='fulfilled'?'verified':r.reason instanceof GuestClientPendingError?'not-associated':'unavailable'}))});
  throw new GuestClientPendingError();
 }
 return verified[0];
}
