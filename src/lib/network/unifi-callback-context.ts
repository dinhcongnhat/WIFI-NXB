import {mappedGuestWlan} from './unifi-vap-identity';
import {resolveConnection} from './connections';
import {configuredHotspotSites,hotspotClient} from './campaign-hotspot';
import {readManagedApSnapshot} from './ap-ssh';
import {PORTAL_AP_DEADLINE_MS} from './unifi-portal-association';
import {CampaignHotspotError,GuestClientPendingError,normalizeMac,validMac} from './campaign-hotspot-policy';
const rows=(r:unknown):Record<string,any>[]=>{const data=(r as {data?:unknown})?.data;if(!Array.isArray(data))throw new GuestClientPendingError();return data;};
/** Concurrent and repeated callbacks for one client share a single AP lookup (no SSH storm per request). */
const lookups=new Map<string,{at:number;value:Promise<string>}>();
const LOOKUP_REUSE_MS=10_000;
/** Older AP firmware omits ssid. Recover it from fresh station evidence, never from a default campaign. */
export function resolveCallbackSsid(site:string,mac:string,apMac:string):Promise<string>{
 const key=`${site}|${mac}|${apMac}`,now=Date.now();
 for(const [k,entry] of lookups)if(now-entry.at>=LOOKUP_REUSE_MS)lookups.delete(k);
 const current=lookups.get(key);if(current)return current.value;
 const entry={at:now,value:lookupCallbackSsid(site,mac,apMac)};lookups.set(key,entry);
 // Pending association settles quickly: only reuse a failure while it is in flight.
 entry.value.catch(()=>{if(lookups.get(key)===entry)lookups.delete(key);});
 return entry.value;
}
export function clearCallbackSsidLookups():void{lookups.clear();}
async function lookupCallbackSsid(site:string,mac:string,apMac:string):Promise<string>{
 if(!validMac(mac)||!validMac(apMac))throw new CampaignHotspotError('Định danh WiFi không hợp lệ.');
 const connection=await resolveConnection('UNIFI');
 if(!configuredHotspotSites(connection).includes(site))throw new CampaignHotspotError('Site WiFi không được quản lý.');
 const client=hotspotClient(connection,site);
 let devices:Record<string,any>[],settings:Record<string,any>[],snapshot:Record<string,any>;
 try{
  [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(rows),client.siteRequest('get/setting').then(rows)]);
  const aps=devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===apMac),mgmt=settings.find(s=>s.key==='mgmt');
  if(aps.length!==1||!mgmt)throw new GuestClientPendingError();
  // Pinned host key, live hostapd attestation of this station, bounded time, and no
  // priority over AP revocations or interactive portal checks.
  snapshot=await readManagedApSnapshot({connectionId:connection.id,site,apMac,host:aps[0].ip,username:mgmt.x_ssh_username??mgmt.ssh_username,password:mgmt.x_ssh_password??mgmt.ssh_password,requirePinned:true,stationMac:mac,deadlineMs:PORTAL_AP_DEADLINE_MS,priority:'background'}) as Record<string,any>;
 }catch{throw new GuestClientPendingError();}
 if(normalizeMac(snapshot?.mac)!==apMac||!Array.isArray(snapshot.vap_table))throw new CampaignHotspotError('Điểm phát không khớp kết nối WiFi.');
 const matches=snapshot.vap_table.filter((v:any)=>Array.isArray(v.sta_table)&&v.sta_table.some((s:any)=>normalizeMac(s.mac)===mac));
 if(!matches.length)throw new GuestClientPendingError();
 if(matches.length!==1)throw new CampaignHotspotError('Kết nối WiFi không rõ định danh.');
 const vap=matches[0],ap=devices.find(d=>normalizeMac(d.mac)===apMac);
 if(vap.up!==true||vap.state!=='RUN'||typeof vap.essid!=='string'||!vap.essid.trim()||vap.essid.length>128||!mappedGuestWlan(vap,ap?.vap_table))throw new CampaignHotspotError('Thiết bị không thuộc WiFi portal.');
 return vap.essid;
}
