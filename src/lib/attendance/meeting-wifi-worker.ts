import {hotspotOwnershipKey,parseHotspotOwnership} from '@/lib/network/campaign-hotspot-policy';
import {createUnifiMeetingWifiAdapter} from './meeting-wifi-unifi';
import {randomUUID} from 'node:crypto';
import {Prisma} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {resolveConnection} from '@/lib/network/connections';
import {configuredHotspotSites,controllerRows,hotspotClient,hotspotPortalReady,readHotspotWlans} from '@/lib/network/campaign-hotspot';
import {isGatewaySsid} from '@/lib/network/hotspot-gateway';
import {runMeetingAccessCleanupTick} from './meeting-access-cleanup';
import {runMeetingAccessRenewalTick} from './meeting-access-renewal';
import {readMeetingSettings,MEETING_ROOM_APS,MEETING_SUPPRESSED_APS,MEETING_ROOM_SSID,MEETING_DAILY_SSID} from './meeting-settings';
import {MeetingWifiPendingError,reconcileMeetingWifi,type MeetingWifiOwnership,type RoomWifiAdapter} from './meeting-wifi-policy';
export const MEETING_WIFI_STATUS_KEY='attendance:meeting-wifi:status';
const PREFIX='attendance:meeting-wifi:owned:';
const CLEANUP_PREFIX='attendance:meeting-wifi:cleanup:';
const LOCK='attendance:meeting-wifi:lock';
const LEASE=60000;
const RENEW="if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) else return 0 end";
const RELEASE="if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
/** Registered only after the controller-specific write API has been verified. No speculative writes. */
let adapterFactory:((input:{client:ReturnType<typeof hotspotClient>;meetingWlanId:string;dailyWlanId:string;site:string;previous:MeetingWifiOwnership|null;assertLease:()=>Promise<void>})=>RoomWifiAdapter)|undefined=createUnifiMeetingWifiAdapter;
export function registerMeetingWifiAdapter(factory:NonNullable<typeof adapterFactory>){adapterFactory=factory;}
/** Only fresh AP-reported operational VAPs can confirm that controller provisioning reached the room AP (PHÒNG HỌP T11 - 2). */
export function roomBroadcastObserved(devices:Record<string,unknown>[],meetingWlanId:string,dailyWlanId:string):boolean{
 const live=(mac:string)=>{const matches=devices.filter(d=>String(d.mac).toLowerCase()===mac);return matches.length===1&&matches[0].state===1&&Number.isFinite(matches[0].last_seen)&&Number(matches[0].last_seen)*1000>=Date.now()-120000&&Number(matches[0].last_seen)*1000<=Date.now()+5000&&Array.isArray(matches[0].vap_table)?matches[0]:null;};
 return MEETING_ROOM_APS.every(ap=>{const d=live(ap.mac);return d&&(d.vap_table as any[]).some(v=>v.wlanconf_id===meetingWlanId&&(isGatewaySsid(MEETING_ROOM_SSID)?v.is_guest!==true:v.is_guest===true)&&v.up===true&&v.state==='RUN');})&&MEETING_SUPPRESSED_APS.every(ap=>{const d=live(ap.mac);return d&&(d.vap_table as any[]).filter(v=>(v.wlanconf_id??v.id)===dailyWlanId).every(v=>v.up===false&&v.state!=='RUN');});
}
export async function runMeetingWifiTick(){
 if(process.env.APP_SERVER_MODE!=='backend'||process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true')return;
 const token=randomUUID();if(await redis.set(LOCK,token,'PX',LEASE,'NX')!=='OK')return;
 const assertLease=async()=>{if(Number(await redis.eval(RENEW,1,LOCK,token,LEASE))!==1)throw new Error('Meeting WiFi lease lost');};
 const status={lastRunAt:new Date().toISOString(),status:'idle',activeMeetings:0,sites:[] as {site:string;status:string;message?:string;owners?:string[];updatedAt?:string}[]};
 try{
  const now=new Date();
  const preapplyMinutes=Math.max(1,Number(process.env.MEETING_WIFI_PREAPPLY_MINUTES||30));
  const preapplyCutoff=new Date(now.getTime()+preapplyMinutes*60000);
  const [sessions,records,cleanupRecords]=await Promise.all([prisma.attendanceSession.findMany({where:{status:{in:['READY','ACTIVE']},endTime:{gt:now}}}),prisma.systemSetting.findMany({where:{key:{startsWith:PREFIX}}}),prisma.systemSetting.findMany({where:{key:{startsWith:CLEANUP_PREFIX}}})]);
  const dueSessions=sessions.filter(session=>session.status==='ACTIVE'||new Date(session.startTime).getTime()<=preapplyCutoff.getTime());
  const enabled=(await Promise.all(dueSessions.map(async session=>({session,settings:await readMeetingSettings(prisma,session.id)})))).filter(({session,settings})=>settings.attendanceEnabled&&settings.manageRoomWifi&&session.ssid.trim()===MEETING_ROOM_SSID);

  status.activeMeetings=enabled.length;
  if(!enabled.length&&!records.length&&!cleanupRecords.length)return;
  const connection=await resolveConnection('UNIFI');
  const sites=configuredHotspotSites(connection);
  for(const record of records)if(!sites.some(site=>record.key===`${PREFIX}${connection.id}:${site}`))status.sites.push({site:'unresolved',status:'blocked',message:'Còn bản khôi phục WiFi thuộc Controller hoặc site khác; cần kiểm tra trước khi thay đổi.'});
  for(const site of sites){
   const key=`${PREFIX}${connection.id}:${site}`,record=records.find(r=>r.key===key),cleanupKey=`${CLEANUP_PREFIX}${connection.id}:${site}`,cleanupRecord=cleanupRecords.find(r=>r.key===cleanupKey);
   let endedMeetingIds:string[]=[];if(cleanupRecord){const v=cleanupRecord.value as any;if(v?.version!==1||!Array.isArray(v.meetingIds)||v.meetingIds.some((id:unknown)=>typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,92}$/.test(id))){status.sites.push({site,status:'blocked',message:'Dữ liệu dọn quyền phòng họp không hợp lệ.'});continue;}endedMeetingIds=v.meetingIds;}
   const owners=enabled.filter(({session})=>session.unifiSite===site).map(({session})=>session.id);
   if(!owners.length&&!record&&!endedMeetingIds.length)continue;
   let journalPhase:string|undefined;
   try{
    const client=hotspotClient(connection,site);
    if(!owners.length&&!record&&endedMeetingIds.length){const cleanup=await runMeetingAccessCleanupTick({connectionId:connection.id,site,client,endedMeetingIds,assertLease});if(cleanup.pending===0&&cleanup.failed===0){await assertLease();await prisma.systemSetting.deleteMany({where:{key:cleanupKey}});}status.sites.push({site,owners:[],updatedAt:new Date().toISOString(),status:cleanup.pending||cleanup.failed?'restoring':'idle',message:cleanup.pending||cleanup.failed?'Đang dọn quyền Internet của phiên họp đã kết thúc.':'Đã khôi phục WiFi thường ngày và dọn quyền phiên họp.'});continue;}
    const [wlans,devices]=await Promise.all([readHotspotWlans(client),client.siteRequest('stat/device').then(controllerRows)]);
    const meeting=wlans.filter(w=>String(w.name??w.ssid??'').trim()===MEETING_ROOM_SSID),daily=wlans.filter(w=>String(w.name??w.ssid??'').trim()===MEETING_DAILY_SSID);
    if(meeting.length!==1||daily.length!==1)throw new Error('Cần đúng một SSID WIFI PHÒNG HỌP và NXBST-2026; không tự tạo mạng thay thế.');
    let previous:MeetingWifiOwnership|null=null;
    if(record){const value=record.value as unknown as MeetingWifiOwnership;if(![1,2].includes(value?.version)||!Array.isArray(value.owners)||!value.before||!value.applied||!['prepared','active','restoring'].includes(value.phase))throw new Error('Dữ liệu khôi phục WiFi cần kiểm tra.');previous=value;journalPhase=value.phase;}
    if(owners.length&&previous?.phase!=='restoring'&&MEETING_ROOM_APS.some(ap=>!devices.some(d=>String(d.mac).toLowerCase()===ap.mac&&d.state===1)))throw new Error('Hai AP phòng họp phải trực tuyến trước khi chuyển WiFi.');
    if(!adapterFactory)throw new Error('Chưa xác minh API cấu hình phát WiFi theo AP; chưa thay đổi Controller.');
    const adapter=adapterFactory({client,meetingWlanId:meeting[0]._id,dailyWlanId:daily[0]._id,site,previous,assertLease});
    const validate=adapter.validate.bind(adapter);
    adapter.validate=async()=>{
     const currentWlans=await readHotspotWlans(client),currentMeeting=currentWlans.find(w=>w._id===meeting[0]._id);
     const portalOwnership=parseHotspotOwnership((await prisma.systemSetting.findUnique({where:{key:hotspotOwnershipKey(connection.id,site)}}))?.value);
     // MikroTik Hotspot room SSID: the router gates it, so the UniFi guest portal must stay OFF.
     if(isGatewaySsid(MEETING_ROOM_SSID)){if(currentMeeting?.is_guest!==false)throw new Error('WIFI PHÒNG HỌP chạy qua MikroTik Hotspot: phải tắt UniFi guest portal (is_guest=false) trước khi phát.');}
     else if(currentMeeting?.is_guest!==true||!(await hotspotPortalReady(client))||!portalOwnership?.wlans.some(w=>w.wlanId===meeting[0]._id))throw new Error('Đang chờ cổng WiFi riêng của hệ thống sẵn sàng trước khi phát mạng phòng họp.');
     await validate();
    };
    await reconcileMeetingWifi({owners,previous,adapter,assertLease,save:async value=>{await assertLease();journalPhase=value?.phase;if(!value){endedMeetingIds=Array.from(new Set([...endedMeetingIds,...(previous?.consentOwners??previous?.owners??[])]));if(endedMeetingIds.length){const value={version:1,meetingIds:endedMeetingIds};await prisma.systemSetting.upsert({where:{key:cleanupKey},create:{key:cleanupKey,value},update:{value}});}await prisma.systemSetting.delete({where:{key}});return;}
     // A meeting that left the owners (ended early, back-to-back with the next) is queued for
     // access cleanup now, not only when the room WiFi is finally restored (F-6aa634d269).
     const gone=(value.consentOwners??[]).filter(id=>!owners.includes(id));
     if(gone.length){endedMeetingIds=Array.from(new Set([...endedMeetingIds,...gone]));const queued={version:1,meetingIds:endedMeetingIds};await prisma.systemSetting.upsert({where:{key:cleanupKey},create:{key:cleanupKey,value:queued},update:{value:queued}});value={...value,consentOwners:value.consentOwners!.filter(id=>owners.includes(id))};}
     const json=value as unknown as Prisma.InputJsonValue;await prisma.systemSetting.upsert({where:{key},create:{key,value:json},update:{value:json}});}});
    if(endedMeetingIds.length){const cleanup=await runMeetingAccessCleanupTick({connectionId:connection.id,site,client,endedMeetingIds,assertLease});if(cleanup.pending===0&&cleanup.failed===0){await assertLease();await prisma.systemSetting.deleteMany({where:{key:cleanupKey}});endedMeetingIds=[];}}
    if(owners.length){
     const observed=await client.siteRequest('stat/device').then(controllerRows).catch(()=>[]);
     const ready=roomBroadcastObserved(observed,meeting[0]._id,daily[0]._id);
     const renewal=ready?await runMeetingAccessRenewalTick({connectionId:connection.id,site,client,assertLease}):undefined;
     status.sites.push({site,owners,updatedAt:new Date().toISOString(),status:ready?'active':'applying',...(renewal?.failed?{message:'WiFi sẵn sàng; có quyền Internet cần đối soát lại.'}:{}),...(!ready?{message:'Đang chờ AP nhận cấu hình WiFi phòng họp.'}:{})});
    }else status.sites.push({site,status:endedMeetingIds.length?'restoring':'idle',owners:[],updatedAt:new Date().toISOString(),message:'Đã khôi phục cấu hình phát WiFi trên Controller.'});
   }catch(error){status.sites.push({site,owners,updatedAt:new Date().toISOString(),status:journalPhase==='restoring'?'restoring':error instanceof MeetingWifiPendingError?'applying':'blocked',message:error instanceof Error?error.message:'Không thể chuyển WiFi phòng họp.'});}
  }
  status.status=status.sites.some(s=>s.status==='blocked')?'needs-attention':status.sites.some(s=>s.status==='restoring')?'restoring':status.sites.some(s=>s.status==='applying')?'applying':status.activeMeetings?'active':'idle';
 }catch{status.status='error';}
 finally{try{await assertLease();await redis.set(MEETING_WIFI_STATUS_KEY,JSON.stringify(status),'EX',120);}finally{await redis.eval(RELEASE,1,LOCK,token).catch(()=>{});}}
}
const worker=globalThis as unknown as {meetingWifiTimer?:ReturnType<typeof setTimeout>};
export function startMeetingWifiWorker(intervalMs=5000){
 if(process.env.APP_SERVER_MODE!=='backend'||process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||worker.meetingWifiTimer)return;
 const tick=async()=>{try{await runMeetingWifiTick();}catch{}finally{worker.meetingWifiTimer=setTimeout(()=>void tick(),intervalMs);worker.meetingWifiTimer.unref?.();}};
 worker.meetingWifiTimer=setTimeout(()=>void tick(),1000);worker.meetingWifiTimer.unref?.();
}
