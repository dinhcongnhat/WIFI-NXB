import {NextRequest,NextResponse} from 'next/server';
import {prisma} from '@/lib/prisma';
import {cleanMac,hasPublishedGate,resolvePortalAccess} from '@/lib/attendance/runtime';
import {readAttendanceBody,signedAttendanceContext,AttendanceSubmissionError} from '@/lib/attendance/portal-submission';
import {assertPortalRequestSource} from '@/lib/network/portal-source';
import {CampaignHotspotError} from '@/lib/network/campaign-hotspot-policy';
import {PortalContextError} from '@/lib/attendance/runtime';
import {attestAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
import {readMeetingSettings} from '@/lib/attendance/meeting-settings';
export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
 try{
  const body=await readAttendanceBody(req);
  const context=signedAttendanceContext(body);
  await assertPortalRequestSource(req,context.mac);
  const runtime=await resolvePortalAccess(prisma,context,body.portalSessionId);
  if(!runtime)return NextResponse.json({success:false,error:'Phiên kết nối đã hết hạn.'},{status:400});
  if(!runtime.attendanceSession||!hasPublishedGate(runtime.layout,'attendance_gate',runtime.device))return NextResponse.json({success:false,error:'Không có bước điểm danh cho phiên này.'},{status:403});
  const settings=await readMeetingSettings(prisma,runtime.attendanceSession.id);
  await attestAttendanceGuestSkip(runtime.portalSessionId,runtime.attendanceSession.endTime);
  // Passive discovery may have seen the client before the guest chose to skip.
  await prisma.attendanceUnregisteredClient.deleteMany({where:{sessionId:runtime.attendanceSession.id,mac:cleanMac(body.mac)}});
  return NextResponse.json({success:true},{headers:{'Cache-Control':'no-store'}});
 }catch(error){if(error instanceof AttendanceSubmissionError||error instanceof CampaignHotspotError)return NextResponse.json({success:false,error:error.message},{status:error.status});if(error instanceof PortalContextError)return NextResponse.json({success:false,error:error.message},{status:400});return NextResponse.json({success:false,error:'Không thể tiếp tục với tư cách khách mời. Vui lòng thử lại.'},{status:503});}
}
