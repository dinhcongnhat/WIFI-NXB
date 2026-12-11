import { AccessError, getIdentity, withPermission } from '@/lib/api-access';
import { NextRequest, NextResponse } from 'next/server';
import { attendanceSessionView } from '@/lib/attendance/session-view';
import { reserveStream, subscribeAttendance } from '@/lib/attendance/stream-hub';
import { hasPermission } from '@/lib/permissions';
export const dynamic='force-dynamic';
const MAX_STREAMS_PER_ADMIN=6;
const REAUTH_MS=30_000;
// The client reconnects through withPermission when the stream ends.
const MAX_STREAM_MS=15*60_000;
async function handleGET(req:NextRequest,{params: routeParams}:{params:Promise<{id:string}>}) {
  const params = await routeParams;
  const identity=await getIdentity(req);
  const release=reserveStream(identity.id,MAX_STREAMS_PER_ADMIN);
  if(!release)throw new AccessError(429,'Đang mở quá nhiều luồng điểm danh. Hãy đóng bớt tab rồi thử lại.');
  let initial:Awaited<ReturnType<typeof attendanceSessionView>>;
  try{initial=await attendanceSessionView(params.id);}catch(error){release();throw error;}
  if(!initial){release();return NextResponse.json({success:false,error:'Không tìm thấy buổi điểm danh.'},{status:404});}
  const pathname=new URL(req.url).pathname;
  let abort=()=>{};
  let closed=false,unsubscribe:(()=>void)|null=null,timer:ReturnType<typeof setInterval>|null=null,reauth:ReturnType<typeof setInterval>|null=null,lifetime:ReturnType<typeof setTimeout>|null=null,pushing=false;
  const cleanup=()=>{if(closed)return;closed=true;if(timer)clearInterval(timer);if(reauth)clearInterval(reauth);if(lifetime)clearTimeout(lifetime);unsubscribe?.();release();req.signal.removeEventListener('abort',abort);};
  const stream=new ReadableStream<Uint8Array>({
    start(controller){
      const send=(data:NonNullable<typeof initial>)=>{
        if(closed)return;
        try{controller.enqueue(new TextEncoder().encode(`event: attendance_update\ndata: ${JSON.stringify({...data,sessionId:data.id})}\n\n`));}catch{cleanup();}
      };
      const end=()=>{try{controller.close();}catch{}cleanup();};
      send(initial!);
      const push=async()=>{
        if(closed || pushing)return;pushing=true;
        try{const data=await attendanceSessionView(params.id);if(data)send(data);else{controller.enqueue(new TextEncoder().encode('event: session_deleted\ndata: {}\n\n'));end();}}catch{/* next fallback poll retries */}finally{pushing=false;}
      };
      // Revocation (logout, password reset, disable, lost permission, expiry) closes an open stream.
      const verify=async()=>{
        try{const user=await getIdentity(req);if(!hasPermission(user.role,user.permissions,'read',pathname))end();}catch{end();}
      };
      abort=end;
      req.signal.addEventListener('abort',abort,{once:true});
      if(req.signal.aborted){abort();return;}
      timer=setInterval(()=>void push(),5000);
      reauth=setInterval(()=>void verify(),REAUTH_MS);
      lifetime=setTimeout(end,MAX_STREAM_MS);
      unsubscribe=subscribeAttendance(params.id,()=>void push());
    },cancel:cleanup,
  });
  return new Response(stream,{headers:{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'}});
}
export const GET=withPermission('read',handleGET);
