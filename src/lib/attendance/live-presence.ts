import {resolveConnection} from '@/lib/network/connections';
import {hotspotClient,controllerRows} from '@/lib/network/campaign-hotspot';
import {readManagedApAttendanceStations} from '@/lib/network/ap-ssh';
import {isGatewaySsid} from '@/lib/network/hotspot-gateway';
import {observedClients,normalizedMac,onlineAccessPoint} from './observations';

const FRESH_INFORM_SECONDS=60;
function hasFreshControllerInform(value:unknown,nowMs:number):boolean{
 const raw=typeof value==='number'?value:typeof value==='string'&&value.trim()?Number(value):NaN;
 if(!Number.isFinite(raw)||raw<=0)return false;
 const ms=raw>1e12?raw:raw*1000;
 return ms>=nowMs-FRESH_INFORM_SECONDS*1000&&ms<=nowMs+15000;
}

/** AP association across either room AP overrides lagging Controller client informs. */
export async function readRoomAttendancePresence(input:{site:string;ssid:string;targets:string[];devices:any[];clients:any[]}) {
 const connection=await resolveConnection('UNIFI');
 const controller=hotspotClient(connection,input.site);
 const settings=controllerRows(await controller.siteRequest('get/setting'));
 const mgmt=settings.filter(s=>s.key==='mgmt');
 if(mgmt.length!==1)throw Error('Attendance SSH configuration unavailable');
 const healthyAps=new Set<string>();
 const reads=await Promise.allSettled(input.targets.map(async mac=>{
  const matches=input.devices.filter(d=>normalizedMac(d.mac)===mac&&onlineAccessPoint(d));
  if(matches.length!==1)throw Error('Attendance AP unavailable');
  const ap=matches[0];
  const rows=await readManagedApAttendanceStations({connectionId:connection.id,site:input.site,apMac:mac,host:ap.ip||ap.ipAddress,
   username:String(mgmt[0].x_ssh_username??mgmt[0].ssh_username??''),password:String(mgmt[0].x_ssh_password??mgmt[0].ssh_password??''),
   requirePinned:true,deadlineMs:10000,ssid:input.ssid,controllerVaps:ap.vap_table,gateway:isGatewaySsid(input.ssid)});
  healthyAps.add(mac);return rows;
 }));
 reads.forEach((r,idx)=>{
  if(r.status==='rejected'){
   console.warn('[attendance-live-presence] Direct AP SSH station read failed',{site:input.site,apMac:input.targets[idx],error:r.reason instanceof Error?r.reason.message:String(r.reason)});
  }
 });
 const direct=reads.flatMap(r=>r.status==='fulfilled'?r.value:[]);
 const nowMs=Date.now();
 const freshFallbackAps=new Set(
  input.targets.filter(mac=>{
   if(healthyAps.has(mac))return false;
   const ap=input.devices.find(d=>normalizedMac(d.mac)===mac&&onlineAccessPoint(d));
   return !!ap&&hasFreshControllerInform(ap.last_seen??ap.lastSeen,nowMs);
  })
 );
 const fallbackClientMacs=new Set<string>();
 // Direct AP station reads replace Controller rows for healthyAps. If direct SSH to an online room AP
 // transiently fails while Controller informs are fresh (<60s), retain only fresh Controller rows as fallback.
 const controllerRowsKept=input.clients.filter(c=>{
  const isRoomTarget=String(c.ssid??c.essid??'').trim()===input.ssid&&input.targets.includes(normalizedMac(c.apMac??c.ap_mac));
  if(!isRoomTarget)return true;
  const apMac=normalizedMac(c.apMac??c.ap_mac);
  if(healthyAps.has(apMac))return false;
  if(freshFallbackAps.has(apMac)&&hasFreshControllerInform(c.last_seen??c.lastSeen,nowMs)){
   const clientMac=normalizedMac(c.mac??c.macAddress);
   if(clientMac)fallbackClientMacs.add(clientMac);
   return true;
  }
  return false;
 });
 const merged=new Map(observedClients(controllerRowsKept,input.devices).map(c=>[c.mac,c]));
 for(const row of observedClients(direct,input.devices)){
  fallbackClientMacs.delete(row.mac);
  merged.set(row.mac,row);
 }
 return {clients:[...merged.values()],healthy:healthyAps.size===input.targets.length,fallbackClientMacs};
}
