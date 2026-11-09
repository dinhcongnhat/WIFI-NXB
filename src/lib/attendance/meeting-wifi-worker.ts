import {hotspotOwnershipKey,parseHotspotOwnership} from '@/lib/network/campaign-hotspot-policy';
import {createUnifiMeetingWifiAdapter} from './meeting-wifi-unifi';
import {randomUUID} from 'node:crypto';
import {Prisma} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {resolveConnection} from '@/lib/network/connections';
import {configuredHotspotSites,controllerRows,hotspotClient,hotspotPortalReady,readHotspotWlans} from '@/lib/network/campaign-hotspot';
import {readMeetingSettings,MEETING_ROOM_APS,MEETING_ROOM_SSID,MEETING_DAILY_SSID} from './meeting-settings';
import {reconcileMeetingWifi,type MeetingWifiOwnership,type RoomWifiAdapter} from './meeting-wifi-policy';
export const MEETING_WIFI_STATUS_KEY='attendance:meeting-wifi:status';
const PREFIX='attendance:meeting-wifi:owned:';
const LOCK='attendance:meeting-wifi:lock';
const LEASE=60000;
const RENEW="if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) else return 0 end";
const RELEASE="if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
/** Registered only after the controller-specific write API has been verified. No speculative writes. */
let adapterFactory:((input:{client:ReturnType<typeof hotspotClient>;meetingWlanId:string;dailyWlanId:string;site:string;previous:MeetingWifiOwnership|null;assertLease:()=>Promise<void>})=>RoomWifiAdapter)|undefined=createUnifiMeetingWifiAdapter;
export function registerMeetingWifiAdapter(factory:NonNullable<typeof adapterFactory>){adapterFactory=factory;}
/** Only fresh AP-reported operational VAPs can confirm that controller provisioning reached both room APs. */
function roomBroadcastObserved(devices:Record<string,unknown>[],meetingWlanId:string,dailyWlanId:string):boolean{
 return MEETING_ROOM_APS.every(ap=>{
  const matches=devices.filter(device=>String(device.mac).toLowerCase()===ap.mac);
  if(matches.length!==1||matches[0].state!==1||!Array.isArray(matches[0].vap_table))return false;
  const vaps=matches[0].vap_table.filter((vap):vap is Record<string,unknown>=>!!vap&&typeof vap==='object'&&!Array.isArray(vap));
  const meeting=vaps.some(vap=>String(vap.essid??'').trim()===MEETING_ROOM_SSID&&vap.wlanconf_id===meetingWlanId&&vap.is_guest===true&&vap.up===true&&vap.state==='RUN');
  const dailyAbsent=vaps.filter(vap=>String(vap.essid??'').trim()===MEETING_DAILY_SSID||(vap.wlanconf_id??vap.id)===dailyWlanId).every(vap=>vap.up===false&&vap.state!=='RUN');
  return meeting&&dailyAbsent;
 });
}
export async function runMeetingWifiTick(){
 if(process.env.APP_SERVER_MODE!=='backend'||process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true')return;
 const token=randomUUID();if(await redis.set(LOCK,token,'PX',LEASE,'NX')!=='OK')return;
 const assertLease=async()=>{if(Number(await redis.eval(RENEW,1,LOCK,token,LEASE))!==1)throw new Error('Meeting WiFi lease lost');};
 const status={lastRunAt:new Date().toISOString(),status:'idle',activeMeetings:0,sites:[] as {site:string;status:string;message?:string}[]};
 try{
  const now=new Date();
  const [sessions,records]=await Promise.all([prisma.attendanceSession.findMany({where:{status:{in:['READY','ACTIVE']},endTime:{gt:now}}}),prisma.systemSetting.findMany({where:{key:{startsWith:PREFIX}}})]);
  const enabled=(await Promise.all(sessions.map(async session=>({session,settings:await readMeetingSettings(prisma,session.id)})))).filter(({session,settings})=>settings.attendanceEnabled&&settings.manageRoomWifi&&session.ssid.trim()===MEETING_ROOM_SSID);
  for(const {session} of enabled)if(session.status==='READY')await prisma.attendanceSession.updateMany({where:{id:session.id,status:'READY',endTime:{gt:now}},data:{status:'ACTIVE'}});
  status.activeMeetings=enabled.length;
  if(!enabled.length&&!records.length)return;
  const connection=await resolveConnection('UNIFI');
  const sites=configuredHotspotSites(connection);
  for(const record of records)if(!sites.some(site=>record.key===`${PREFIX}${connection.id}:${site}`))status.sites.push({site:'unresolved',status:'blocked',message:'Còn bản khôi phục WiFi thuộc Controller hoặc site khác; cần kiểm tra trước khi thay đổi.'});
  for(const site of sites){
   const key=`${PREFIX}${connection.id}:${site}`,record=records.find(r=>r.key===key);
   const owners=enabled.filter(({session})=>session.unifiSite===site).map(({session})=>session.id);
   if(!owners.length&&!record)continue;
   try{
    const client=hotspotClient(connection,site);
    const [wlans,devices]=await Promise.all([readHotspotWlans(client),client.siteRequest('stat/device').then(controllerRows)]);
    const meeting=wlans.filter(w=>String(w.name??w.ssid??'').trim()===MEETING_ROOM_SSID),daily=wlans.filter(w=>String(w.name??w.ssid??'').trim()===MEETING_DAILY_SSID);
    if(meeting.length!==1||daily.length!==1)throw new Error('Cần đúng một SSID WIFI PHÒNG HỌP và NXBCTQGST; không tự tạo mạng thay thế.');
    if(owners.length&&MEETING_ROOM_APS.some(ap=>!devices.some(d=>String(d.mac).toLowerCase()===ap.mac&&d.state===1)))throw new Error('Hai AP phòng họp phải trực tuyến trước khi chuyển WiFi.');
    if(owners.length){
     const portalOwnership=parseHotspotOwnership((await prisma.systemSetting.findUnique({where:{key:hotspotOwnershipKey(connection.id,site)}}))?.value);
     if(meeting[0].is_guest!==true||!(await hotspotPortalReady(client))||!portalOwnership?.wlans.some(w=>w.wlanId===meeting[0]._id))throw new Error('Đang chờ cổng WiFi riêng của hệ thống sẵn sàng trước khi phát mạng phòng họp.');
    }
    if(!adapterFactory)throw new Error('Chưa xác minh API cấu hình phát WiFi theo AP; chưa thay đổi Controller.');
    let previous:MeetingWifiOwnership|null=null;
    if(record){const value=record.value as unknown as MeetingWifiOwnership;if(value?.version!==1||!Array.isArray(value.owners)||!value.before||!value.applied||!['prepared','active','restoring'].includes(value.phase))throw new Error('Dữ liệu khôi phục WiFi cần kiểm tra.');previous=value;}
    const adapter=adapterFactory({client,meetingWlanId:meeting[0]._id,dailyWlanId:daily[0]._id,site,previous,assertLease});
    await reconcileMeetingWifi({owners,previous,adapter,assertLease,save:async value=>{await assertLease();if(!value){await prisma.systemSetting.delete({where:{key}});return;}const json=value as unknown as Prisma.InputJsonValue;await prisma.systemSetting.upsert({where:{key},create:{key,value:json},update:{value:json}});}});
    if(owners.length){
     const observed=await client.siteRequest('stat/device').then(controllerRows).catch(()=>[]);
     const ready=roomBroadcastObserved(observed,meeting[0]._id,daily[0]._id);
     status.sites.push({site,status:ready?'active':'applying',...(!ready?{message:'Đang chờ AP nhận cấu hình WiFi phòng họp.'}:{})});
    }else status.sites.push({site,status:'restored',message:'Đã khôi phục cấu hình phát WiFi trên Controller.'});
   }catch(error){status.sites.push({site,status:'blocked',message:error instanceof Error?error.message:'Không thể chuyển WiFi phòng họp.'});}
  }
  status.status=status.sites.some(s=>s.status==='blocked')?'needs-attention':status.sites.some(s=>s.status==='applying')?'applying':status.activeMeetings?'active':'idle';
 }catch{status.status='error';}
 finally{try{await assertLease();await redis.set(MEETING_WIFI_STATUS_KEY,JSON.stringify(status),'EX',120);}finally{await redis.eval(RELEASE,1,LOCK,token).catch(()=>{});}}
}
const worker=globalThis as unknown as {meetingWifiTimer?:ReturnType<typeof setTimeout>};
export function startMeetingWifiWorker(intervalMs=5000){
 if(process.env.APP_SERVER_MODE!=='backend'||process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||worker.meetingWifiTimer)return;
 const tick=async()=>{try{await runMeetingWifiTick();}catch{}finally{worker.meetingWifiTimer=setTimeout(()=>void tick(),intervalMs);worker.meetingWifiTimer.unref?.();}};
 worker.meetingWifiTimer=setTimeout(()=>void tick(),1000);worker.meetingWifiTimer.unref?.();
}
