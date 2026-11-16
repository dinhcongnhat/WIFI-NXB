import {NextRequest,NextResponse} from 'next/server';
import {setVideoWatched} from '@/lib/redis';
import {prisma} from '@/lib/prisma';
import {cleanMac,hasPublishedGate,readPortalSessionId,resolvePortalAccess} from '@/lib/attendance/runtime';
import {publishedVideoWaitSeconds,remainingVideoWait,startVideoWait} from '@/lib/video-ad-verification';

/** Preparation records only a server deadline; it never admits a native grant. */
export async function handleVideoAdvertisement(req:NextRequest,start:boolean){
 try{
  const body=await req.json();
  const token=body.portalSessionId||body.sessionId;
  const signed=readPortalSessionId(token),mac=cleanMac(body.mac);
  if(!signed||!mac||signed.mac!==mac)return NextResponse.json({success:false,error:'Valid portalSessionId and mac are required'},{status:400});
  const runtime=await resolvePortalAccess(prisma,{mac},token);
  if(!runtime||!hasPublishedGate(runtime.layout,'video_gate',runtime.device))return NextResponse.json({success:false,error:'No published video for this portal session'},{status:400});
  const duration=publishedVideoWaitSeconds(runtime.layout,runtime.device);
  // Completing without a start supports older open portal pages, but never skips the wait.
  const remaining=start?await startVideoWait(token,duration):await remainingVideoWait(token,duration);
  if(start)return NextResponse.json({success:true,remainingMs:remaining},{headers:{'Cache-Control':'no-store'}});
  if(remaining>0){
   const remainingMs=await startVideoWait(token,duration);
   return NextResponse.json({success:false,error:'Vui lòng xem quảng cáo đủ thời gian trước khi tiếp tục.',remainingMs},{status:409,headers:{'Cache-Control':'no-store','Retry-After':String(Math.max(1,Math.ceil(remainingMs/1000)))}});
  }
  await setVideoWatched(`${runtime.portalSessionId}:${mac}`);
  return NextResponse.json({success:true},{headers:{'Cache-Control':'no-store'}});
 }catch(error){
  console.error('Video verification error:',error);
  return NextResponse.json({success:false,error:'Internal server error'},{status:500});
 }
}
