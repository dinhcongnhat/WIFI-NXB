import {NextRequest,NextResponse} from 'next/server';
import {prisma} from '@/lib/prisma';
import {cleanMac,hasPublishedGate,resolvePortalAccess} from '@/lib/attendance/runtime';
import {attestAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
 try{
  const body=await req.json();
  if(typeof body.portalSessionId!=='string'||typeof body.mac!=='string'||!body.mac)return NextResponse.json({success:false,error:'Thiếu phiên kết nối hợp lệ.'},{status:400});
  const runtime=await resolvePortalAccess(prisma,{mac:body.mac,ssid:body.ssid,apMac:body.apMac,unifiSite:body.unifiSite},body.portalSessionId);
  if(!runtime)return NextResponse.json({success:false,error:'Phiên kết nối đã hết hạn.'},{status:400});
  if(!runtime.attendanceSession||!hasPublishedGate(runtime.layout,'attendance_gate',runtime.device))return NextResponse.json({success:false,error:'Không có bước điểm danh cho phiên này.'},{status:403});
  await attestAttendanceGuestSkip(runtime.portalSessionId,runtime.attendanceSession.endTime);
  // Passive discovery may have seen the client before the guest chose to skip.
  await prisma.attendanceUnregisteredClient.deleteMany({where:{sessionId:runtime.attendanceSession.id,mac:cleanMac(body.mac)}});
  return NextResponse.json({success:true},{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({success:false,error:'Không thể tiếp tục với tư cách khách mời. Vui lòng thử lại.'},{status:503});}
}
