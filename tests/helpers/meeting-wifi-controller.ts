import {vi} from 'vitest';
import {createUnifiMeetingWifiAdapter} from '@/lib/attendance/meeting-wifi-unifi';
import type {MeetingWifiOwnership} from '@/lib/attendance/meeting-wifi-policy';
import {MEETING_ROOM_APS} from '@/lib/attendance/meeting-settings';
// Room APs follow the configured list (T11-2 only since 17/11/2026); T11-1 stays an ordinary site AP.
export const room:string[]=MEETING_ROOM_APS.map(ap=>ap.mac),hall=['a4:f8:ff:32:d0:b0','70:a7:41:eb:a1:49'],other='aa:bb:cc:dd:ee:ff',retired='a4:f8:ff:32:c5:58';
export function fixture(){
 const groups:any[]=[{_id:'daily-original',name:'Daily',device_macs:[...hall,other]},{_id:'meeting-original',name:'Room',device_macs:room}];
 const wlans:any[]=[{_id:'meeting',name:'WIFI PHÒNG HỌP',enabled:false,ap_group_mode:'groups',ap_group_ids:['meeting-original'],is_guest:true},{_id:'daily',name:'NXBST-2026',enabled:true,ap_group_mode:'groups',ap_group_ids:['daily-original'],is_guest:true}];
 const events:string[]=[];let sequence=0;const cp=(x:any)=>structuredClone(x);
 const membership=(w:any)=>groups.filter(g=>w.ap_group_ids.includes(g._id)).flatMap(g=>g.device_macs);
 const devices=()=>[...room,...hall,other,retired].map(mac=>({mac,type:'uap',state:1,last_seen:Date.now()/1000,vap_table:wlans.filter(w=>w.enabled&&membership(w).includes(mac)).map(w=>({essid:w.name,wlanconf_id:w._id,is_guest:true,up:true,state:'RUN'}))}));
 const client={rawRequest:vi.fn(async(path:string,method='GET',body?:any)=>{if(method==='GET')return cp(groups);if(method==='POST'){groups.push({_id:`managed-${++sequence}`,...cp(body)});return {};}const g=groups.find(g=>g._id===path.split('/').pop());if(method==='PUT'){Object.assign(g,cp(body));return {};}throw Error('Unexpected group mutation');}),siteRequest:vi.fn(async(path:string,method='GET',body?:any)=>{if(path==='rest/wlanconf')return {data:cp(wlans)};if(path==='stat/device'){events.push('radio-read');return {data:devices()};}if(method==='PUT'){const w=wlans.find(w=>w._id===path.split('/').pop());events.push(`${w._id}:${body.enabled}`);Object.assign(w,cp(body));return {meta:{rc:'ok'}};}throw Error('unexpected');})};
 const adapter=(previous?:MeetingWifiOwnership|null)=>createUnifiMeetingWifiAdapter({client:client as any,site:'default',meetingWlanId:'meeting',dailyWlanId:'daily',previous});
 return {groups,wlans,client,events,membership,adapter};
}
