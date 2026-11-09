import {createHash} from 'node:crypto';
import type {UnifiClient} from '@/lib/unifi';
import {controllerRows,readHotspotWlans} from '@/lib/network/campaign-hotspot';
import {MEETING_ROOM_APS} from './meeting-settings';
import type {RoomWifiAdapter,RoomWifiSnapshot,MeetingWifiOwnership} from './meeting-wifi-policy';
type Row=Record<string,any>;
const normalize=(value:unknown)=>String(value??'').trim().toLowerCase();
const sorted=(values:string[])=>Array.from(new Set(values.map(normalize))).sort();
const list=(value:unknown):Row[]=>Array.isArray(value)?value:controllerRows(value);
const object=(value:unknown):Row=>{if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Cấu hình WiFi phòng họp không hợp lệ.');return value as Row;};
/** AP-group CRUD verified against UniFi Network 10.6.109's own frontend (module 393482). */
export function createUnifiMeetingWifiAdapter({client,site,meetingWlanId,dailyWlanId,previous,assertLease=async()=>{}}:{client:UnifiClient;site:string;meetingWlanId:string;dailyWlanId:string;previous?:MeetingWifiOwnership|null;assertLease?:()=>Promise<void>}):RoomWifiAdapter{
 const path=`/v2/api/site/${encodeURIComponent(site)}/apgroups`;
 const suffix=createHash('sha256').update(`${site}:${meetingWlanId}:${dailyWlanId}`).digest('hex').slice(0,16);
 const names={meetingGroup:`WiFiMarketing meeting ${suffix}`,dailyGroup:`WiFiMarketing daily ${suffix}`};
 const marker=(key:keyof typeof names)=>`@owned:${names[key]}`;
 let dependencies:string[]|undefined=previous?.before.dependencies?Object.keys(object(previous.before.dependencies)):undefined;
 const readAll=async()=>{const [groups,wlans,devices]=await Promise.all([client.rawRequest(path).then(list),readHotspotWlans(client),client.siteRequest('stat/device').then(controllerRows)]);return {groups,wlans,devices};};
 const findOwned=(groups:Row[],key:keyof typeof names)=>{const matches=groups.filter(g=>g.name===names[key]);if(matches.length>1)throw new Error('Trùng nhóm AP do hệ thống quản lý.');return matches[0];};
 const members=(wlan:Row,groups:Row[],devices:Row[])=>{
  if(wlan.ap_group_mode==='all')return sorted(devices.filter(d=>d.type==='uap'||d.type==='ap').map(d=>d.mac));
  if(!['devices','groups'].includes(wlan.ap_group_mode)||!Array.isArray(wlan.ap_group_ids)||!wlan.ap_group_ids.length)throw new Error('Chưa xác minh phạm vi phát WiFi hiện tại.');
  const selected=wlan.ap_group_ids.map((id:string)=>{const group=groups.find(g=>g._id===id);if(!group||!Array.isArray(group.device_macs))throw new Error('Không đọc được thành viên nhóm AP.');return group;});
  return sorted(selected.flatMap((g:Row)=>g.device_macs));
 };
 const snapshot=async():Promise<RoomWifiSnapshot>=>{
  const {groups,wlans,devices}=await readAll();
  const meeting=wlans.find(w=>w._id===meetingWlanId),daily=wlans.find(w=>w._id===dailyWlanId);if(!meeting||!daily)throw new Error('SSID phòng họp hoặc SSID thường ngày đã thay đổi.');
  if(!dependencies)dependencies=sorted([meeting,daily].flatMap(w=>Array.isArray(w.ap_group_ids)?w.ap_group_ids:[]).filter(id=>!Object.values(names).some(name=>groups.some(g=>g._id===id&&g.name===name))));
  const groupIds=new Map(Object.entries(names).flatMap(([key])=>{const group=findOwned(groups,key as keyof typeof names);return group?[[group._id,marker(key as keyof typeof names)] as [string,string]]:[];}));
  const wlan=(value:Row)=>({enabled:value.enabled!==false,ap_group_mode:value.ap_group_mode,ap_group_ids:Array.isArray(value.ap_group_ids)?[...value.ap_group_ids].map(id=>groupIds.get(id)||id):[],members:members(value,groups,devices)});
  const group=(key:keyof typeof names)=>{const value=findOwned(groups,key);return value?{name:value.name,for_wlanconf:value.for_wlanconf,device_macs:sorted(value.device_macs||[])}:null;};
  return {meetingWlan:wlan(meeting),dailyWlan:wlan(daily),meetingGroup:group('meetingGroup'),dailyGroup:group('dailyGroup'),dependencies:Object.fromEntries(dependencies.map(id=>{const group=groups.find(g=>g._id===id);return [id,group?sorted(group.device_macs||[]):null];}))};
 };
 return {
  read:snapshot,
  validate:async()=>{
   const {devices,groups,wlans}=await readAll();
   if(!previous&&Object.values(names).some(name=>groups.some(group=>group.name===name)))throw new Error('Nhóm AP phòng họp đã tồn tại nhưng chưa có dữ liệu sở hữu.');
   if(MEETING_ROOM_APS.some(ap=>!devices.some(d=>normalize(d.mac)===ap.mac&&d.state===1)))throw new Error('Hai AP phòng họp phải trực tuyến trước khi chuyển WiFi.');
   // A new ownership cycle must restore to meeting OFF / daily ON on both room APs.
   // Existing ownership skips this initial-baseline guard so interrupted activation remains recoverable.
   if(!previous){
    const meeting=wlans.find(w=>w._id===meetingWlanId),daily=wlans.find(w=>w._id===dailyWlanId);
    if(!meeting||!daily)throw new Error('SSID phòng họp hoặc SSID thường ngày đã thay đổi.');
    const meetingMembers=members(meeting,groups,devices),dailyMembers=members(daily,groups,devices);
    if((meeting.enabled!==false&&MEETING_ROOM_APS.some(ap=>meetingMembers.includes(ap.mac)))||daily.enabled===false||MEETING_ROOM_APS.some(ap=>!dailyMembers.includes(ap.mac)))throw new Error('Cần cấu hình thường ngày trên cả hai AP: tắt WIFI PHÒNG HỌP và bật NXBCTQGST trước khi quản lý buổi họp.');
   }
  },
  desired:(before)=>{
   const meeting=object(before.meetingWlan),daily=object(before.dailyWlan),room=MEETING_ROOM_APS.map(ap=>ap.mac);
   const meetingMembers=sorted([...(meeting.enabled?meeting.members:[]),...room]),dailyMembers=sorted(daily.members.filter((mac:string)=>!room.includes(mac as typeof room[number])));
   // An empty group can mean "all APs" on some controller versions. Disable only when the original broadcast was confined to the room.
   if(!dailyMembers.length&&daily.members.some((mac:string)=>!room.includes(mac as typeof room[number])))throw new Error('Không thể tắt WiFi thường ngày mà giữ nguyên các AP ngoài phòng họp.');
   return {...before,meetingGroup:{name:names.meetingGroup,for_wlanconf:false,device_macs:meetingMembers},dailyGroup:dailyMembers.length?{name:names.dailyGroup,for_wlanconf:false,device_macs:dailyMembers}:null,
    meetingWlan:{enabled:true,ap_group_mode:'groups',ap_group_ids:[marker('meetingGroup')],members:meetingMembers},
    dailyWlan:dailyMembers.length?{enabled:daily.enabled,ap_group_mode:'groups',ap_group_ids:[marker('dailyGroup')],members:dailyMembers}:{...daily,enabled:false}};
  },
  write:async(value)=>{
   let groups=list(await client.rawRequest(path));
   const ids=new Map<string,string>();
   for(const key of ['meetingGroup','dailyGroup'] as const){
    const desired=value[key];let group=findOwned(groups,key);
    if(desired){await assertLease();const payload=object(desired);if(group)await client.rawRequest(`${path}/${encodeURIComponent(group._id)}`,'PUT',{...group,...payload});else await client.rawRequest(path,'POST',payload);
     groups=list(await client.rawRequest(path));group=findOwned(groups,key);if(!group?._id)throw new Error('Không xác nhận được nhóm AP đã tạo.');ids.set(marker(key),group._id);}
   }
   for(const [key,id] of [['meetingWlan',meetingWlanId],['dailyWlan',dailyWlanId]] as const){const wlan=object(value[key]);const groupIds=wlan.ap_group_ids.map((groupId:string)=>groupId.startsWith('@owned:')?ids.get(groupId):groupId);if(groupIds.some((id:unknown)=>!id))throw new Error('Không xác định được nhóm phát WiFi.');await assertLease();const response=await client.siteRequest(`rest/wlanconf/${encodeURIComponent(id)}`,'PUT',{enabled:wlan.enabled,ap_group_mode:wlan.ap_group_mode,ap_group_ids:groupIds});if(response?.meta?.rc!=='ok')throw new Error('Controller từ chối cập nhật phạm vi phát WiFi.');}
   for(const key of ['meetingGroup','dailyGroup'] as const)if(!value[key]){const group=findOwned(groups,key);if(group){await assertLease();await client.rawRequest(`${path}/${encodeURIComponent(group._id)}`,'DELETE');}}
  },
 };
}
