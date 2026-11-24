import {hasMeetingGuestAdmission} from './meeting-guests';
import {prisma} from '@/lib/prisma';
import {readMeetingSettings} from './meeting-settings';
import {CampaignHotspotError,normalizeMac} from '@/lib/network/campaign-hotspot-policy';

/** Final grant boundary: site-wide native guest access never substitutes for meeting registration. */
/** `gateway`: the room VLAN (MikroTik Hotspot server) is the location proof instead of an AP MAC. */
export async function assertManagedMeetingAdmission(scope:{campaignId:string;site:string;ssid:string;mac:string;apMac:string;gateway?:boolean}):Promise<boolean>{
 if(scope.ssid.trim()!=='WIFI PHÒNG HỌP'&&!scope.campaignId.startsWith('meeting_'))return false;
 const now=new Date();
 // Same window as the effective meeting campaign: early check-in before startTime
 // must be able to connect, otherwise registered attendees stall at the grant step.
 const sessions=await prisma.attendanceSession.findMany({where:{ssid:scope.ssid.trim(),unifiSite:scope.site,status:{in:['ACTIVE','READY']},endTime:{gt:now}},select:{id:true,targetApMacs:true}});
 const managed=[];
 for(const session of sessions){
  const aps=Array.isArray(session.targetApMacs)?session.targetApMacs.map(normalizeMac):[];
  if(aps.length&&!scope.gateway&&!aps.includes(normalizeMac(scope.apMac)))continue;
  const settings=await readMeetingSettings(prisma,session.id);
  if(settings.manageRoomWifi&&settings.attendanceEnabled)managed.push(session);
 }
 if(!managed.length&&!scope.campaignId.startsWith('meeting_'))return false;
 if(managed.length!==1||scope.campaignId!=='meeting_'+managed[0].id)throw new CampaignHotspotError('Chưa xác định được phiên điểm danh của WiFi phòng họp. Hãy mở lại trang WiFi.',403);
 const registration=await prisma.attendanceRegistration.findFirst({where:{sessionId:managed[0].id,primaryMac:normalizeMac(scope.mac)},select:{id:true}});
 if(!registration&&!await hasMeetingGuestAdmission(managed[0].id,scope.mac))throw new CampaignHotspotError('Bạn cần hoàn tất điểm danh rồi bấm Kết nối để sử dụng Internet.',403);
 return true;
}
