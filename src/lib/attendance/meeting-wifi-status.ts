import type {MeetingWifiStatusDto} from '@/types/attendance';
export const MEETING_WIFI_STATUS_KEY='attendance:meeting-wifi:status';
export interface MeetingWifiSnapshot {
 lastRunAt?:string;status?:string;activeMeetings?:number;
 sites?:Array<{site:string;status:string;message?:string;owners?:string[];updatedAt?:string}>;
}
export interface MeetingWifiSession {id:string;unifiSite:string;status:string;manageRoomWifi?:boolean}
export function meetingWifiStatusForSession(session:MeetingWifiSession,snapshot:MeetingWifiSnapshot|null,now=new Date()):MeetingWifiStatusDto {
 const reserved=session.manageRoomWifi && ['READY','ACTIVE'].includes(session.status);
 if(!session.manageRoomWifi)return {status:'idle'};
 const site=snapshot?.sites?.find(item=>item.site===session.unifiSite);
 const lastRunAt=snapshot?.lastRunAt;
 const base={...(lastRunAt?{lastRunAt}:{}),...(site?.updatedAt?{updatedAt:site.updatedAt}:{})};
 if(!site)return {...base,status:reserved?'preparing':'idle',...(reserved?{message:'Đang chờ bộ lập lịch xác nhận WiFi phòng họp.'}:{})};
 const updated=Date.parse(site.updatedAt||lastRunAt||'');
 if(!Number.isFinite(updated)||now.getTime()-updated>120000)return {...base,status:'blocked',message:'Trạng thái WiFi đã cũ; chưa xác nhận cấu hình AP hiện tại.'};
 if(site.status==='blocked'||site.status==='restoring')return {...base,status:site.status,message:site.message};
 if(!reserved)return {...base,status:'idle'};
 if(!site.owners?.includes(session.id))return {...base,status:'preparing',message:'Đang chờ áp dụng WiFi cho buổi họp này.'};
 const status=['preparing','applying','active'].includes(site.status)?site.status as 'preparing'|'applying'|'active':'preparing';
 return {...base,status,message:site.message};
}
