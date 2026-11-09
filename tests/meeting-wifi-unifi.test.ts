import {describe,expect,it,vi} from 'vitest';
import {createUnifiMeetingWifiAdapter} from '@/lib/attendance/meeting-wifi-unifi';
import {reconcileMeetingWifi,type MeetingWifiOwnership} from '@/lib/attendance/meeting-wifi-policy';
const room=['a4:f8:ff:32:b4:b7','a4:f8:ff:32:c5:58'];
function controller(){
 const groups:any[]=[{_id:'all',name:'All APs',for_wlanconf:false,device_macs:[...room,'aa:bb:cc:dd:ee:ff']},{_id:'meeting-old',name:'Old meeting group',for_wlanconf:true,device_macs:['aa:bb:cc:dd:ee:ff']}];
 const wlans:any[]=[{_id:'meeting',name:'WIFI PHÒNG HỌP ',enabled:true,ap_group_mode:'devices',ap_group_ids:['meeting-old'],security:'open',is_guest:false},{_id:'daily',name:'NXBCTQGST',enabled:true,ap_group_mode:'all',ap_group_ids:[],security:'wpapsk',wpa_psk:'never-write-this'}];
 const devices=[...room,'aa:bb:cc:dd:ee:ff'].map(mac=>({mac,type:'uap',state:1}));
 let next=0;
 const copy=(v:unknown)=>JSON.parse(JSON.stringify(v));
 const client={rawRequest:vi.fn(async(path:string,method='GET',body?:any)=>{if(method==='GET')return copy(groups);if(method==='POST'){const created={_id:`owned-${++next}`,...copy(body)};groups.push(created);return copy(created);}const id=path.split('/').pop();if(method==='PUT'){Object.assign(groups.find(g=>g._id===id),copy(body));return {};}if(method==='DELETE'){groups.splice(groups.findIndex(g=>g._id===id),1);return {};}throw new Error('unexpected request');}),siteRequest:vi.fn(async(path:string,method='GET',body?:any)=>{if(path==='stat/device')return {data:copy(devices)};if(path==='rest/wlanconf'&&method==='GET')return {data:copy(wlans)};if(path.startsWith('rest/wlanconf/')&&method==='PUT'){Object.assign(wlans.find(w=>w._id===path.split('/').pop()),copy(body));return {meta:{rc:'ok'}};}throw new Error(`unexpected ${path}`);})};
 const adapter=(previous?:MeetingWifiOwnership|null)=>createUnifiMeetingWifiAdapter({client:client as any,site:'default',meetingWlanId:'meeting',dailyWlanId:'daily',previous});
 return {groups,wlans,devices,client,adapter};
}
describe('verified UniFi room APgroup adapter',()=>{
 it('adds meeting and suppresses daily only on two APs, then restores exact broadcast state without touching credentials or shared groups',async()=>{
  const f=controller(),baseline=JSON.parse(JSON.stringify({groups:f.groups,wlans:f.wlans}));let owned:MeetingWifiOwnership|null=null;const save=async(v:MeetingWifiOwnership|null)=>{owned=v;};
  await reconcileMeetingWifi({owners:['one'],previous:owned,adapter:f.adapter(owned),save});
  const dailyGroup=f.groups.find(g=>g._id===f.wlans[1].ap_group_ids[0]);expect(dailyGroup.device_macs).toEqual(['aa:bb:cc:dd:ee:ff']);
  const meetingGroup=f.groups.find(g=>g._id===f.wlans[0].ap_group_ids[0]);expect(meetingGroup.device_macs).toEqual([...room,'aa:bb:cc:dd:ee:ff'].sort());expect(f.groups.slice(0,2)).toEqual(baseline.groups);
  for(const call of f.client.siteRequest.mock.calls.filter(c=>c[1]==='PUT'))expect(Object.keys(call[2]).sort()).toEqual(['ap_group_ids','ap_group_mode','enabled']);
  await reconcileMeetingWifi({owners:['one','two'],previous:owned,adapter:f.adapter(owned),save});
  expect((owned as MeetingWifiOwnership|null)?.owners).toEqual(['one','two']);
  await reconcileMeetingWifi({owners:[],previous:owned,adapter:f.adapter(owned),save});expect({groups:f.groups,wlans:f.wlans}).toEqual(baseline);expect(owned).toBeNull();
 });
 it('recovers interrupted activation that created a group but did not attach both WLANs',async()=>{const f=controller();let owned:MeetingWifiOwnership|null=null;const adapter=f.adapter();const before=await adapter.read();owned={version:1,owners:['one'],phase:'prepared',before,applied:adapter.desired(before)};const group=owned.applied.meetingGroup as any;f.groups.push({_id:'interrupted',...group});await reconcileMeetingWifi({owners:['one'],previous:owned,adapter:f.adapter(owned),save:async v=>{owned=v;}});expect(owned?.phase).toBe('active');expect(f.groups.filter(g=>g.name===group.name)).toHaveLength(1);});
 it('never uses an empty APgroup as an all-AP broadcast',async()=>{const f=controller();f.groups[0].device_macs=[...room];f.devices.splice(2);const adapter=f.adapter(),before=await adapter.read(),desired=adapter.desired(before);expect((desired.dailyWlan as any).enabled).toBe(false);expect(desired.dailyGroup).toBeNull();});
 it.each(['meeting-already-on','daily-disabled','daily-missing-one-room'])('rejects an initial baseline that cannot restore daily WiFi on both room APs: %s',async reason=>{
  const f=controller(),save=vi.fn();
  if(reason==='meeting-already-on')f.groups[1].device_macs.push(room[0]);
  if(reason==='daily-disabled')f.wlans[1].enabled=false;
  if(reason==='daily-missing-one-room'){f.wlans[1].ap_group_mode='groups';f.wlans[1].ap_group_ids=['all'];f.groups[0].device_macs=f.groups[0].device_macs.filter((mac:string)=>mac!==room[1]);}
  await expect(reconcileMeetingWifi({owners:['one'],previous:null,adapter:f.adapter(),save})).rejects.toThrow('cấu hình thường ngày');
  expect(save).not.toHaveBeenCalled();expect(f.client.rawRequest.mock.calls.every(c=>!c[1]||c[1]==='GET')).toBe(true);expect(f.client.siteRequest.mock.calls.every(c=>!c[1]||c[1]==='GET')).toBe(true);
 });
 it('rejects offline target APs before creating groups or modifying WLANs',async()=>{const f=controller();f.devices[0].state=0;await expect(reconcileMeetingWifi({owners:['one'],previous:null,adapter:f.adapter(),save:vi.fn()})).rejects.toThrow('trực tuyến');expect(f.client.rawRequest.mock.calls.every(c=>!c[1]||c[1]==='GET')).toBe(true);expect(f.client.siteRequest.mock.calls.every(c=>!c[1]||c[1]==='GET')).toBe(true);});
});
