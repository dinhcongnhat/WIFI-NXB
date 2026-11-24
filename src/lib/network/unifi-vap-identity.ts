import {normalizeMac,validMac} from './campaign-hotspot-policy';
type Vap=Record<string,any>;
/** Controller id is the AP-local slot on recent firmware; wlanconf_id is the database identity. */
export function controllerWlanId(vap:Vap):string|undefined {
 const id=vap.wlanconf_id??vap.id;return typeof id==='string'&&id? id:undefined;
}
/** Join fresh authenticated AP evidence to controller configuration by BSSID, never SSID alone. */
/** `anyWlan`: MikroTik Hotspot SSIDs are not UniFi guest WLANs; same BSSID join, no guest flag. */
export function mappedGuestWlan(vap:Vap,controllerVaps:unknown,anyWlan=false):string|null {
 if(!Array.isArray(controllerVaps))return null;
 const matches=controllerVaps.filter((v:Vap)=>{
  if(!v||(!anyWlan&&v.is_guest!==true)||v.essid!==vap.essid||!controllerWlanId(v))return false;
  if(vap.wlanconf_id&&vap.wlanconf_id!==controllerWlanId(v))return false;
  if(validMac(vap.bssid)&&validMac(v.bssid))return normalizeMac(vap.bssid)===normalizeMac(v.bssid)&&(v.id===undefined||vap.id===undefined||v.id===vap.id);
  // Legacy firmware reports the global WLAN identity directly. Local slot ids are insufficient.
  return (vap.wlanconf_id??vap.id)===controllerWlanId(v);
 });
 return matches.length===1?controllerWlanId(matches[0])!:null;
}
export function matchesGuestVap(vap:Vap,wlanId:string,controllerVaps?:unknown):boolean {
 return controllerVaps===undefined?(vap.wlanconf_id??vap.id)===wlanId:mappedGuestWlan(vap,controllerVaps)===wlanId;
}
