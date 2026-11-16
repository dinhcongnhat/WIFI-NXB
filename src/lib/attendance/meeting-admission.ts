import {hasMeetingGuestAdmission} from './meeting-guests';
import {prisma} from '@/lib/prisma';
import {readMeetingSettings} from './meeting-settings';
import {CampaignHotspotError,normalizeMac} from '@/lib/network/campaign-hotspot-policy';

/** Final grant boundary: site-wide native guest access never substitutes for meeting registration. */
export async function assertManagedMeetingAdmission(scope:{campaignId:string;site:string;ssid:string;mac:string;apMac:string}):Promise<boolean>{
 if(scope.ssid.trim()!=='WIFI PHÒNG HỌP'&&!scope.campaignId.startsWith('meeting_'))return false;
 const now=new Date();
 const sessions=await prisma.attendanceSession.findMany({where:{ssid:scope.ssid.trim(),unifiSite:scope.site,status:{in:['ACTIVE','READY']},startTime:{lte:now},endTime:{gt:now}},select:{id:true,targetApMacs:true}});
 const managed=[];
 for(const session of sessions){
  const aps=Array.isArray(session.targetApMacs)?session.targetApMacs.map(normalizeMac):[];
  if(aps.length&&!aps.includes(normalizeMac(scope.apMac)))continue;
  const settings=await readMeetingSettings(prisma,session.id);
  if(settings.manageRoomWifi&&settings.attendanceEnabled)managed.push(session);
 }
 if(!managed.length&&!scope.campaignId.startsWith('meeting_'))return false;
 if(managed.length!==1||scope.campaignId!=='meeting_'+managed[0].id)throw new CampaignHotspotError('Chưa xác định được phiên điểm danh của WiFi phòng họp. Hãy mở lại trang WiFi.',403);
 const registration=await prisma.attendanceRegistration.findFirst({where:{sessionId:managed[0].id,primaryMac:normalizeMac(scope.mac)},select:{id:true}});
 if(!registration&&!await hasMeetingGuestAdmission(managed[0].id,scope.mac))throw new CampaignHotspotError('Bạn cần hoàn tất điểm danh rồi bấm Kết nối để sử dụng Internet.',403);
 return true;
}
