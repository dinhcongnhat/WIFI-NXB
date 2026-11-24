import {resolveConnection} from '@/lib/network/connections';
import {hotspotClient,controllerRows} from '@/lib/network/campaign-hotspot';
import {readManagedApAttendanceStations} from '@/lib/network/ap-ssh';
import {isGatewaySsid} from '@/lib/network/hotspot-gateway';
import {observedClients,normalizedMac,onlineAccessPoint} from './observations';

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
   requirePinned:true,deadlineMs:6000,ssid:input.ssid,controllerVaps:ap.vap_table,gateway:isGatewaySsid(input.ssid)});
  healthyAps.add(mac);return rows;
 }));
 const direct=reads.flatMap(r=>r.status==='fulfilled'?r.value:[]);
 // Room presence must come from a fresh AP station read. A stale Controller
 // row from an unreadable room AP cannot prove reconnection or reset an absence.
 const controllerRowsKept=input.clients.filter(c=>!(String(c.ssid??c.essid??'').trim()===input.ssid&&input.targets.includes(normalizedMac(c.apMac??c.ap_mac))));
 const merged=new Map(observedClients(controllerRowsKept,input.devices).map(c=>[c.mac,c]));
 for(const row of observedClients(direct,input.devices))merged.set(row.mac,row);
 return {clients:[...merged.values()],healthy:healthyAps.size===input.targets.length};
}
