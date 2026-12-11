import {createHash} from 'node:crypto';
import type {UnifiClient} from '@/lib/unifi';
import {controllerRows,readHotspotWlans} from '@/lib/network/campaign-hotspot';
import {MEETING_ROOM_APS,MEETING_SUPPRESSED_APS,MEETING_ROOM_SSID} from './meeting-settings';
import {isGatewaySsid} from '@/lib/network/hotspot-gateway';
import {MeetingWifiPendingError,type RoomWifiAdapter,type RoomWifiSnapshot,type MeetingWifiOwnership} from './meeting-wifi-policy';
type Row=Record<string,any>;
const normal=(v:unknown)=>String(v??'').trim().toLowerCase();
const sorted=(values:string[])=>Array.from(new Set(values.map(normal))).sort();
const list=(v:unknown):Row[]=>Array.isArray(v)?v:controllerRows(v);
const room=MEETING_ROOM_APS.map(ap=>ap.mac),suppressed=MEETING_SUPPRESSED_APS.map(ap=>ap.mac);
const canonical=(v:unknown):string=>Array.isArray(v)?`[${v.map(canonical).join(',')}]`:v&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical((v as Row)[k])}`).join(',')}}`:JSON.stringify(v);
const same=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
/** AP-group CRUD was verified against the running UniFi controller. Only WLAN broadcast fields are written. */
export function createUnifiMeetingWifiAdapter({client,site,meetingWlanId,dailyWlanId,previous,assertLease=async()=>{}}:{client:UnifiClient;site:string;meetingWlanId:string;dailyWlanId:string;previous?:MeetingWifiOwnership|null;assertLease?:()=>Promise<void>}):RoomWifiAdapter{
 const path=`/v2/api/site/${encodeURIComponent(site)}/apgroups`,suffix=createHash('sha256').update(`${site}:${meetingWlanId}:${dailyWlanId}`).digest('hex').slice(0,16);
 const names={meeting:`WiFiMarketing meeting ${suffix}`,daily:`WiFiMarketing daily ${suffix}`};
 const all=async()=>{const [groups,wlans,devices]=await Promise.all([client.rawRequest(path).then(list),readHotspotWlans(client),client.siteRequest('stat/device').then(controllerRows)]);return {groups,wlans,devices};};
 const find=(wlans:Row[],id:string)=>{const matches=wlans.filter(w=>w._id===id);if(matches.length!==1)throw Error('SSID phòng họp hoặc NXBST-2026 đã thay đổi.');return matches[0];};
 const members=(w:Row,groups:Row[],devices:Row[])=>{
  if(w.ap_group_mode==='all')return sorted(devices.filter(d=>['uap','ap'].includes(d.type)).map(d=>d.mac));
  if(!['devices','groups'].includes(w.ap_group_mode)||!Array.isArray(w.ap_group_ids)||!w.ap_group_ids.length)throw Error('Chưa xác minh phạm vi phát WiFi hiện tại.');
  return sorted(w.ap_group_ids.flatMap((id:string)=>{const group=groups.find(g=>g._id===id);if(!group||!Array.isArray(group.device_macs))throw Error('Không đọc được thành viên nhóm AP.');return group.device_macs;}));
 };
 const config=(w:Row)=>({enabled:w.enabled!==false,ap_group_mode:w.ap_group_mode,ap_group_ids:[...(w.ap_group_ids??[])]});
 const read=async():Promise<RoomWifiSnapshot>=>{const {groups,wlans,devices}=await all(),meeting=find(wlans,meetingWlanId),daily=find(wlans,dailyWlanId);return {meeting:{enabled:meeting.enabled!==false,members:members(meeting,groups,devices)},daily:{enabled:daily.enabled!==false,members:members(daily,groups,devices).filter(mac=>suppressed.includes(mac as typeof suppressed[number]))},restore:{meeting:config(meeting),daily:config(daily)},wlanIds:{meeting:meetingWlanId,daily:dailyWlanId}};};
 const matches=(a:RoomWifiSnapshot,b:RoomWifiSnapshot)=>same(a.meeting,b.meeting)&&same(a.daily,b.daily)&&same(a.wlanIds,b.wlanIds);
 const canRecover=(current:RoomWifiSnapshot,before:RoomWifiSnapshot,applied:RoomWifiSnapshot)=>same(current.wlanIds,before.wlanIds)&&same(current.wlanIds,applied.wlanIds)&&['meeting','daily'].every(k=>same(current[k],before[k])||same(current[k],applied[k]));
 const verifyRadio=async(id:string,macs:readonly string[],present:boolean)=>{
  const devices=controllerRows(await client.siteRequest('stat/device'));
  for(const mac of macs){const matches=devices.filter(d=>normal(d.mac)===mac),device=matches[0];if(matches.length!==1||device.state!==1||!Array.isArray(device.vap_table)||(!Number.isFinite(device.last_seen)||Number(device.last_seen)*1000<Date.now()-120000||Number(device.last_seen)*1000>Date.now()+5000))throw new MeetingWifiPendingError('Đang chờ AP trực tuyến báo lại cấu hình WiFi.');const vaps=device.vap_table.filter((v:Row)=>(v.wlanconf_id??v.id)===id);const running=vaps.some((v:Row)=>v.up===true&&v.state==='RUN'&&(id!==meetingWlanId||(isGatewaySsid(MEETING_ROOM_SSID)?v.is_guest!==true:v.is_guest===true)));if(present?!running:vaps.some((v:Row)=>v.up!==false||v.state==='RUN'))throw new MeetingWifiPendingError('Đang chờ AP nhận cấu hình WiFi phòng họp.');}
 };
 const groupFor=async(kind:keyof typeof names,desired:string[])=>{
  let groups=list(await client.rawRequest(path));const matches=groups.filter(g=>g.name===names[kind]);if(matches.length>1)throw Error('Trùng nhóm AP do hệ thống quản lý.');let group:Row|undefined=matches[0];
  if(!desired.length)throw Error('Không dùng nhóm AP rỗng để phát WiFi.');
  const wlans=await readHotspotWlans(client),id=kind==='meeting'?meetingWlanId:dailyWlanId;
  if(group&&wlans.some(w=>w._id!==id&&Array.isArray(w.ap_group_ids)&&w.ap_group_ids.includes(group!._id)))throw Error('Nhóm AP quản lý đang được SSID khác sử dụng.');
  const payload={name:names[kind],for_wlanconf:false,device_macs:sorted(desired)};await assertLease();
  if(group){if(!same(sorted(group.device_macs??[]),payload.device_macs))await client.rawRequest(`${path}/${encodeURIComponent(group._id)}`,'PUT',payload);}else await client.rawRequest(path,'POST',payload);
  groups=list(await client.rawRequest(path));group=groups.find(g=>g.name===names[kind]);if(!group?._id)throw Error('Không xác nhận được nhóm AP đã tạo.');return group._id;
 };
 const writeWlan=async(id:string,value:Row)=>{await assertLease();const result=await client.siteRequest(`rest/wlanconf/${encodeURIComponent(id)}`,'PUT',value);if(result?.meta?.rc!=='ok')throw Error('Controller từ chối cập nhật phạm vi phát WiFi.');};
 const writeDaily=async(value:RoomWifiSnapshot)=>{
  const desired=value.daily as Row,{groups,wlans,devices}=await all(),daily=find(wlans,dailyWlanId),current=members(daily,groups,devices),combined=sorted([...current.filter(mac=>!suppressed.includes(mac as typeof suppressed[number])),...desired.members]);
  if(!desired.enabled||!combined.length)throw Error('Không được tắt NXBST-2026 toàn site.');
  const original=(value.restore as Row).daily;
  let restoreOriginal=false;try{restoreOriginal=original.enabled&&same(members(original,groups,devices),combined);}catch{}
  if(restoreOriginal)await writeWlan(dailyWlanId,original);else{const id=await groupFor('daily',combined);await writeWlan(dailyWlanId,{enabled:true,ap_group_mode:'groups',ap_group_ids:[id]});}
 };
 const writeMeeting=async(value:RoomWifiSnapshot)=>{const target=value.meeting as Row;if(target.enabled){const id=await groupFor('meeting',room);await writeWlan(meetingWlanId,{enabled:true,ap_group_mode:'groups',ap_group_ids:[id]});}else await writeWlan(meetingWlanId,{...(value.restore as Row).meeting,enabled:false});};
 return {version:2,read,matches,canRecover,
  validate:async()=>{if(previous&&previous.version!==2)throw Error('Có snapshot WiFi phòng họp cũ cần khôi phục trước khi chuyển chính sách.');const {devices,groups,wlans}=await all();for(const ap of [...MEETING_ROOM_APS,...MEETING_SUPPRESSED_APS])if(!devices.some(d=>normal(d.mac)===ap.mac&&d.state===1))throw Error(`AP ${ap.name} phải trực tuyến trước khi chuyển WiFi.`);const meeting=find(wlans,meetingWlanId),daily=find(wlans,dailyWlanId);if(daily.enabled===false)throw Error('NXBST-2026 đang tắt toàn site; không tự sửa cấu hình này.');if(!previous&&meeting.enabled!==false)throw Error('Cần tắt WIFI PHÒNG HỌP trước khi quản lý buổi họp mới.');if(members(meeting,groups,devices).some(mac=>!room.includes(mac as typeof room[number])))throw Error('WIFI PHÒNG HỌP chỉ được phát trên AP PHÒNG HỌP T11 - 2.');if(!previous&&suppressed.some(mac=>!members(daily,groups,devices).includes(mac)))throw Error('Thiếu NXBST-2026 thường ngày trên AP tầng 11.');},
  desired:before=>({...before,meeting:{enabled:true,members:sorted(room)},daily:{enabled:true,members:[]}}),
  write:async value=>{if((value.meeting as Row).enabled){await writeMeeting(value);await verifyRadio(meetingWlanId,room,true);await writeDaily(value);await verifyRadio(dailyWlanId,suppressed,false);}else{await writeDaily(value);await verifyRadio(dailyWlanId,(value.daily as Row).members,true);await writeMeeting(value);await verifyRadio(meetingWlanId,room,false);}},
  verify:async value=>{await verifyRadio(meetingWlanId,room,(value.meeting as Row).enabled);await verifyRadio(dailyWlanId,suppressed,(value.daily as Row).members.length===suppressed.length);},
 };
}
