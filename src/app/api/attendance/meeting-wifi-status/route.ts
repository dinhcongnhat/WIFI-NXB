import {NextResponse} from 'next/server';
import {withPermission} from '@/lib/api-access';
import {redis} from '@/lib/redis';
import {MEETING_WIFI_STATUS_KEY} from '@/lib/attendance/meeting-wifi-status';
export const dynamic='force-dynamic';
export const GET=withPermission('read',async()=>{
 try{const raw=await redis.get(MEETING_WIFI_STATUS_KEY);return NextResponse.json({success:true,data:raw?JSON.parse(raw):{status:'preparing',activeMeetings:0,sites:[],message:'Đang chờ bộ lập lịch WiFi phòng họp.'}});}catch{return NextResponse.json({success:false,error:'Không đọc được trạng thái WiFi phòng họp.'},{status:503});}
});
