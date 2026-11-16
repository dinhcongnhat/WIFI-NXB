import {normalizeMac,normalizeSsid,validMac} from './campaign-hotspot-policy';
import {readManagedApRoamingStations} from './ap-ssh';
import {mergeAssociationHints,type AssociationHint} from './unifi-association-hints';
type Row=Record<string,any>;
interface Controller {siteRequest(path:string):Promise<unknown>}
const rows=(response:unknown):Row[]=>{const data=(response as {data?:unknown})?.data;if(!Array.isArray(data))throw Error('Invalid Controller response');return data;};
/** Explicit fleet opt-in; bounded concurrency, existing pins and fresh control-socket proof. */
export async function observeRoamingAps(client:Controller,connectionId:string,site:string):Promise<{stations:Row[];read:number;failed:number}>{
 const setting=(process.env.UNIFI_ROAMING_OBSERVER_APS??'').trim();
 const fleet=setting==='all';
 const configured=setting.split(',').map(normalizeMac).filter(Boolean);
 if(!configured.length)return {stations:[],read:0,failed:0};
 const allowed=Array.from(new Set(configured));
 if(!fleet&&(allowed.length>4||allowed.some(mac=>!validMac(mac))))return {stations:[],read:0,failed:1};
 // Only a small, explicitly named legacy AP subset may use a longer background
 // observation budget. Reject malformed scopes before any network work.
 const slowSetting=(process.env.UNIFI_ROAMING_OBSERVER_SLOW_APS??'').trim();
 const slowAps=slowSetting?slowSetting.split(','):[];
 if(slowSetting.length>71||slowAps.length>4||new Set(slowAps).size!==slowAps.length||slowAps.some(mac=>!validMac(mac)||normalizeMac(mac)!==mac))return {stations:[],read:0,failed:1};
 let read=0,failed=0;
 try{
  const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(rows),client.siteRequest('get/setting').then(rows)]);
  const mgmt=settings.find(s=>s.key==='mgmt');if(!mgmt)throw Error('Missing AP management settings');
  const targets=fleet?devices.filter(d=>d.type==='uap'&&d.state===1&&Array.isArray(d.vap_table)&&d.vap_table.some((v:Row)=>v.is_guest===true)).map(d=>normalizeMac(d.mac)):allowed;
  if(targets.length>96||targets.some(mac=>!validMac(mac))||new Set(targets).size!==targets.length)throw Error('Invalid AP observer fleet');
  const found:Row[][]=[];let next=0;
  // A full fleet can take tens of seconds. Publish each completed AP's location
  // hints immediately, while serializing writes so an older snapshot cannot
  // overwrite a newer one. These hints still require fresh per-client AP proof.
  let publication=Promise.resolve();
  await Promise.all(Array.from({length:Math.min(8,targets.length)},async()=>{while(next<targets.length){const mac=targets[next++];
   try{
    const matches=devices.filter(d=>d.type==='uap'&&d.state===1&&normalizeMac(d.mac)===mac);if(matches.length!==1)throw Error('Pilot AP not uniquely online');
    const ap=matches[0];let apHints:AssociationHint[]=[];
    const stations=await readManagedApRoamingStations({connectionId,site,apMac:mac,host:ap.ip,username:mgmt.x_ssh_username??mgmt.ssh_username,password:mgmt.x_ssh_password??mgmt.ssh_password,requirePinned:true,deadlineMs:slowAps.includes(mac)?10000:6000,controllerVaps:ap.vap_table,collectAssociationHints:rows=>{apHints=rows;}});read++;found.push(stations);
    publication=publication.then(()=>mergeAssociationHints(connectionId,site,mac,apHints));
    await publication;
   }catch{failed++;}
  }}));
  return {stations:found.flat(),read,failed};
 }catch{return {stations:[],read,failed:failed+1};}
}
/** Only an independently observed same-WLAN arrival can supersede an old inform. */
export function mergeRoamingObservations(reported:Row[],observed:Row[]):Row[]{
 const result=reported.slice();
 for(const mac of Array.from(new Set(observed.map(s=>normalizeMac(s.mac))))){
  const fresh=observed.filter(s=>normalizeMac(s.mac)===mac),old=reported.filter(s=>normalizeMac(s.mac)===mac);
  const remove=()=>{for(let i=result.length-1;i>=0;i--)if(normalizeMac(result[i].mac)===mac)result.splice(i,1);};
  if(fresh.length!==1||old.length>1){remove();continue;}
  const current=fresh[0];if(current.apControlVerified!==true||!validMac(mac)||!validMac(normalizeMac(current.ap_mac))||current.is_wired!==false||current.is_guest!==true||!current.wlanconf_id)continue;
  if(old.length){const previous=old[0];if(previous.is_wired!==false||previous.is_guest===false||normalizeSsid(previous.essid??previous.ssid)!==normalizeSsid(current.essid)||((previous.wlanconf_id??previous.wlan_id)&&(previous.wlanconf_id??previous.wlan_id)!==current.wlanconf_id))continue;}
  remove();result.push(current);
 }
 return result;
}
