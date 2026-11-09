import {rollingWorkResetEnabled} from './campaign-session-policy';
import {normalizeSsid} from './campaign-hotspot-policy';
import {controllerWlanId,matchesGuestVap} from './unifi-vap-identity';
import {disconnectApGuest,readManagedApSnapshot,purgeApGuestMac,type ManagedApConnection} from './ap-ssh';
import {CampaignHotspotError,normalizeMac} from './campaign-hotspot-policy';
import type {CampaignSessionScope} from './campaign-sessions';
import {pulseUniFiGuest,guestPulseEligible,readCompletedGuestPulse,associationAfterGuestReset,guestResetBoundary} from './unifi-guest-pulse';
import {stationFromApSnapshot} from './unifi-portal-association';
interface Controller {siteRequest(path:string):Promise<unknown>;kickClient(mac:string):Promise<boolean>;blockClient?(mac:string):Promise<boolean>;unblockClient?(mac:string):Promise<boolean>}
const rows=(r:unknown):Record<string,any>[]=>{const data=(r as {data?:unknown})?.data;if(!Array.isArray(data))throw new CampaignHotspotError('Không đọc được thông tin AP.',502);return data;};
/** Reset and Portal must agree on a same-AP band overlap. Distinct APs and
 * conflicting WLAN/IP/radio identities are still never collapsed. */
function resetApStation(dump:Record<string,any>,scope:CampaignSessionScope,controllerVaps:unknown):{vap:Record<string,any>;station:Record<string,any>}|null{
 const found=dump.vap_table.flatMap((vap:Record<string,any>)=>(Array.isArray(vap.sta_table)?vap.sta_table:[]).filter((s:Record<string,any>)=>normalizeMac(s.mac)===scope.mac).map((station:Record<string,any>)=>({vap,station})));
 if(!found.length)return null;if(found.length===1)return found[0];
 const verified=stationFromApSnapshot(dump,{mac:scope.mac,apMac:scope.apMac,ssid:scope.ssid,unifiSite:scope.site},scope.wlanId,controllerVaps);
 const uptimes=found.map(({station}:any)=>station.uptime),uptime=uptimes.every((u:unknown)=>typeof u==='number'&&Number.isFinite(u)&&u>=0)?Math.min(...uptimes):null;
 return {vap:found[0].vap,station:{...found[0].station,...verified,uptime}};
}
// Share only simultaneous reads across reset clients; no retained authorization cache.
const discoveryReads=new Map<string,Promise<unknown>>();
function discoverySnapshot(input:ManagedApConnection):Promise<unknown>{
 const key=[input.connectionId,input.site,input.apMac,input.host].join(':');
 const existing=discoveryReads.get(key);if(existing)return existing;
 const pending=readManagedApSnapshot(input);discoveryReads.set(key,pending);
 void pending.finally(()=>{if(discoveryReads.get(key)===pending)discoveryReads.delete(key);}).catch(()=>{});
 return pending;
}
/** A controller acknowledgement is not evidence that the radio actually disconnected the client. */
export async function reconnectUniFiGuest(client:Controller,scope:CampaignSessionScope&{resetQueuedAt?:number;resetBoundaryAt?:number;expiresAt?:number},assertLease?:()=>Promise<void>,wait:(ms:number)=>Promise<void>=ms=>new Promise(r=>setTimeout(r,ms))):Promise<'reconnected'|'offline'|'skipped'>{
 const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(rows),client.siteRequest('get/setting').then(rows)]);
 const aps=devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===scope.apMac),mgmt=settings.find(s=>s.key==='mgmt');
 if(aps.length!==1||!mgmt)throw new CampaignHotspotError('Chưa xác minh được điểm phát để kết nối lại.',502);
 let ap=aps[0];
 if(!ap.vap_table?.some((v:any)=>controllerWlanId(v)===scope.wlanId&&normalizeSsid(v.essid)===normalizeSsid(scope.ssid)&&v.is_guest===true))return 'skipped';
 let input:ManagedApConnection={connectionId:scope.connectionId,site:scope.site,apMac:scope.apMac,host:ap.ip,username:mgmt.x_ssh_username??mgmt.ssh_username,password:mgmt.x_ssh_password??mgmt.ssh_password};
 const observe=async()=>{
  const dump=await readManagedApSnapshot({...input,stationMac:scope.mac}) as Record<string,any>;
  if(normalizeMac(dump?.mac)!==input.apMac||!Array.isArray(dump.vap_table))throw new CampaignHotspotError('Điểm phát không khớp phiên WiFi.',502);
  const found=resetApStation(dump,{...scope,apMac:input.apMac},ap.vap_table);
  if(!found)return {state:'offline' as const,uptime:null};
  const {vap,station}=found;
  if(!matchesGuestVap(vap,scope.wlanId,ap.vap_table)||normalizeSsid(vap.essid)!==normalizeSsid(scope.ssid)||vap.up!==true||vap.state!=='RUN')return {state:'skipped' as const,uptime:null};
  if(Array.isArray(dump.guestAuthorizedMacs)?dump.guestAuthorizedMacs.includes(scope.mac):station.authorized===true)throw new CampaignHotspotError('AP vẫn còn quyền Internet; sẽ thử thu hồi lại.',502);
  return {state:'connected' as const,forwardingRevoked:Array.isArray(dump.guestAuthorizedMacs),uptime:typeof station.uptime==='number'&&Number.isFinite(station.uptime)&&station.uptime>=0?station.uptime:null};
 };
 let before=await observe();
 // A guest who was away at reset has already rejoined. Repeating deauth now
 // races the new Portal login; absent forwarding plus fresh association suffices.
 if(before.state==='connected'&&before.forwardingRevoked&&associationAfterGuestReset(scope,before.uptime)){await assertLease?.();return 'reconnected';}
 const completed=client.blockClient&&client.unblockClient&&guestPulseEligible(scope)?await readCompletedGuestPulse(scope):null;
 if(completed?.association){
  const witness=completed.association;
  for(let attempt=0;attempt<4;attempt++){
   const after=attempt?await observe():before;
   if(after.state==='skipped')return 'skipped';
   if(after.state==='offline'||after.uptime!==null&&(input.apMac!==witness.apMac||witness.uptime!==null&&Date.now()-after.uptime*1000>witness.observedAt-witness.uptime*1000+3000))return 'reconnected';
   if(attempt<3){await wait(750);await assertLease?.();}
  }
  throw new CampaignHotspotError('Đang chờ AP cập nhật lần nối lại; không ngắt lặp phiên đã xử lý.',502);
 }
 const resetAt=guestResetBoundary(scope)??0,started=Date.now();
 if(before.state==='offline'&&resetAt>0&&resetAt<=started+5000&&resetAt>=started-120000){
  // stat/sta can keep the old AP (or drop the station) across a roam. Locate
  // the exact MAC on independently authenticated APs advertising this WLAN.
  const candidates=devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)!==input.apMac&&d.vap_table?.some((v:any)=>controllerWlanId(v)===scope.wlanId&&normalizeSsid(v.essid)===normalizeSsid(scope.ssid)&&v.is_guest===true));
  if(candidates.length>96)throw new CampaignHotspotError('Quá nhiều AP để xác minh kết nối lại trong một lượt.',502);
  const found:Record<string,any>[]= [];let moved=false;
  for(let offset=0;offset<candidates.length;offset+=6){
   await assertLease?.();if(Date.now()-started>30000)throw new CampaignHotspotError('Hết thời gian tìm AP hiện tại; sẽ thử lại.',502);
   const batch=await Promise.allSettled(candidates.slice(offset,offset+6).map(async candidate=>{
    const peer={...input,apMac:normalizeMac(candidate.mac),host:candidate.ip,requirePinned:true};
    const dump=await discoverySnapshot(peer) as Record<string,any>;
    if(normalizeMac(dump?.mac)!==peer.apMac||!Array.isArray(dump.vap_table))throw Error('AP discovery identity mismatch');
    let present=false;for(const vap of dump.vap_table)for(const station of Array.isArray(vap.sta_table)?vap.sta_table:[]){
     if(normalizeMac(station.mac)!==scope.mac)continue;
     if(!matchesGuestVap(vap,scope.wlanId,candidate.vap_table)||normalizeSsid(vap.essid)!==normalizeSsid(scope.ssid)||vap.up!==true||vap.state!=='RUN'){moved=true;continue;}
     present=true;
    }
    if(present){resetApStation(dump,{...scope,apMac:peer.apMac},candidate.vap_table);found.push(candidate);}
   }));
   if(batch.some(r=>r.status==='rejected'))throw new CampaignHotspotError('Chưa xác minh đủ AP để kết nối lại; sẽ thử lại.',502);
  }
  if(moved)return 'skipped';
  if(found.length>1)throw new CampaignHotspotError('Kết nối roaming trên nhiều AP chưa ổn định; sẽ thử lại.',502);
  if(found.length===1){
   ap=found[0];input={...input,apMac:normalizeMac(ap.mac),host:ap.ip,requirePinned:true};
   await assertLease?.();await purgeApGuestMac({...input,mac:scope.mac,assertLease});
   before=await observe();
  }
 }
 if(before.state!=='connected')return before.state;
 if(before.forwardingRevoked&&associationAfterGuestReset(scope,before.uptime)){await assertLease?.();return 'reconnected';}
 await assertLease?.();
 if(client.blockClient&&client.unblockClient&&await pulseUniFiGuest({siteRequest:client.siteRequest.bind(client),blockClient:client.blockClient.bind(client),unblockClient:client.unblockClient.bind(client)},scope,async()=>{await assertLease?.();},wait,{association:{apMac:input.apMac,uptime:before.uptime,observedAt:Date.now()},holdMs:10000})){
  const after=await observe();
  if(after.state==='offline'||after.state==='connected'&&before.uptime!==null&&after.uptime!==null&&after.uptime<before.uptime)return 'reconnected';
  if(after.state==='skipped')return 'skipped';
  throw new CampaignHotspotError('Chưa xác nhận thiết bị đã ngắt phiên cũ; sẽ đối soát lại.',502);
 }
 try{if(!await client.kickClient(scope.mac))throw new CampaignHotspotError('Điểm phát từ chối kết nối lại thiết bị.',502);}
 catch(error){
  if(!(error instanceof Error)||error.message!=='api.err.UnknownStation')throw error;
  // Controller telemetry can forget a guest while its AP association survives.
  // The AP helper verifies the current identity/VAP again before one-MAC deauth.
  await assertLease?.();
  const result=await disconnectApGuest({...input,mac:scope.mac,wlanId:scope.wlanId,ssid:scope.ssid,controllerVaps:ap.vap_table,assertLease});
  if(result==='offline')return 'reconnected';if(result==='skipped')return 'skipped';
 }
 for(let attempt=0;attempt<3;attempt++){
  if(attempt)await wait(750);await assertLease?.();const after=await observe();
  if(after.state==='offline')return 'reconnected';if(after.state==='skipped')return 'skipped';
  // The client can rejoin before the next read. A reset radio uptime proves a new association.
  if(before.uptime!==null&&after.uptime!==null&&after.uptime<before.uptime)return 'reconnected';
 }
 throw new CampaignHotspotError('AP chưa ngắt phiên WiFi cũ; hệ thống sẽ thử lại.',502);
}

/** Verify the association before revocation can remove controller/AP telemetry. */
export async function resetUniFiGuestWithPulse(client:Controller,scope:import('./campaign-sessions').CampaignGuestSession,revoke:()=>Promise<void>,check:()=>Promise<void>):Promise<void>{
 const allowed=process.env.UNIFI_PORTAL_RESET_ATOMIC_MACS??'';const enabled=allowed==='*'||allowed.split(',').some(mac=>normalizeMac(mac)===scope.mac);
 if(!enabled||!guestPulseEligible(scope)||!client.blockClient||!client.unblockClient){await revoke();return;}
 const adapter={siteRequest:client.siteRequest.bind(client),blockClient:client.blockClient.bind(client),unblockClient:client.unblockClient.bind(client)};
 if(await readCompletedGuestPulse(scope)){await pulseUniFiGuest(adapter,scope,check,undefined,{whileBlocked:revoke});return;}
 const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(rows),client.siteRequest('get/setting').then(rows)]);
 const aps=devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===scope.apMac),mgmt=settings.find(s=>s.key==='mgmt');
 if(aps.length!==1||!mgmt){await revoke();return;}const ap=aps[0];
 if(!ap.vap_table?.some((v:any)=>controllerWlanId(v)===scope.wlanId&&normalizeSsid(v.essid)===normalizeSsid(scope.ssid)&&v.is_guest===true)){await revoke();return;}
 const dump=await readManagedApSnapshot({connectionId:scope.connectionId,site:scope.site,apMac:scope.apMac,host:ap.ip,username:mgmt.x_ssh_username??mgmt.ssh_username,password:mgmt.x_ssh_password??mgmt.ssh_password,requirePinned:true,stationMac:scope.mac}) as Record<string,any>;
 if(normalizeMac(dump.mac)!==scope.apMac||!Array.isArray(dump.vap_table))throw new CampaignHotspotError('Không xác minh được AP trước Reset.',502);
 const found=resetApStation(dump,scope,ap.vap_table);
 if(!found){await revoke();return;}const {vap:v,station:s}=found;
 if(!matchesGuestVap(v,scope.wlanId,ap.vap_table)||normalizeSsid(v.essid)!==normalizeSsid(scope.ssid)||v.up!==true||v.state!=='RUN')throw new CampaignHotspotError('Thiết bị đã chuyển mạng; không ngắt.',503);
 if(associationAfterGuestReset(scope,typeof s.uptime==='number'?s.uptime:null)){await check();await revoke();return;}
 const association={apMac:scope.apMac,uptime:typeof s.uptime==='number'&&Number.isFinite(s.uptime)&&s.uptime>=0?s.uptime:null,observedAt:Date.now()};
 const handled=await pulseUniFiGuest(adapter,scope,check,undefined,{whileBlocked:revoke,association,holdMs:10000,deferRelease:rollingWorkResetEnabled()&&scope.workResetAt!==undefined});if(!handled)await revoke();
}
