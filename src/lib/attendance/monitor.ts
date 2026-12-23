import {hasMeetingGuestAdmission} from './meeting-guests';
import {isGatewaySsid} from '@/lib/network/hotspot-gateway';
import {continuousAbsenceStart} from './absence-continuity';
import {readRoomAttendancePresence} from './live-presence';
import {readMeetingSettings, getActiveBreak, MEETING_ROOM_SSID} from './meeting-settings';
import {isAttendanceGuest} from './guest-skip';
import {shouldRevokeMeetingGuestAccess,meetingAttendanceComplete} from './meeting-access-policy';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { UnifiClient } from '@/lib/unifi';
import { getUnifiConfig } from '@/lib/settings';
import { evaluateRegistrationState, type CurrentRegistrationState } from './state-machine';
import { lockAttendanceSession } from './locking';
import { normalizedMac, observedClients, onlineAccessPoint, attendanceDurations, effectiveDurationSeconds } from './observations';
import { writeAttendanceSync, bestEffortSync } from './sync-health';

export async function broadcastSessionUpdate(sessionId:string,payload:unknown) {
  try { await bestEffortSync(redis.publish(`attendance:${sessionId}`,JSON.stringify(payload))); } catch {}
}
interface TickResult {activeSessionsCount:number;processedRegistrations:number;unregisteredClientsCount:number;timestamp:string}
let pending:Promise<TickResult>|null=null;
/** One source snapshot per site per cycle; viewers never create additional monitor loops. */
export function runAttendanceMonitorTick():Promise<TickResult> {
  if(pending)return pending;
  const operation=monitorCycle(); pending=operation;
  void operation.finally(()=>{if(pending===operation)pending=null;}).catch(()=>{});
  return operation;
}
async function monitorCycle():Promise<TickResult> {
  const candidates=await prisma.attendanceSession.findMany({where:{status:{in:['ACTIVE','READY']}}});
  const sessionConfigs=await Promise.all(candidates.map(async session=>({session,settings:await readMeetingSettings(prisma,session.id)})));
  const initialSettings=new Map(sessionConfigs.map(({session,settings})=>[session.id,settings]));
  // Managed UniFi room WiFi is live during early check-in: enforce it before startTime too (F-eccc100ac0).
  const enforcedEarly=(session:{ssid:string},settings:{attendanceEnabled:boolean;manageRoomWifi:boolean})=>settings.attendanceEnabled&&settings.manageRoomWifi&&session.ssid===MEETING_ROOM_SSID&&!isGatewaySsid(session.ssid);
  const sessions=sessionConfigs.filter(({session,settings})=>new Date()>=session.endTime || (settings.attendanceEnabled && new Date()>=session.startTime) || enforcedEarly(session,settings)).map(({session})=>session);
  const result:TickResult={activeSessionsCount:sessions.length,processedRegistrations:0,unregisteredClientsCount:0,timestamp:new Date().toISOString()};
  if(!sessions.length)return result;
  const sites=Array.from(new Set(sessions.map(s=>s.unifiSite || 'default')));
  const observations=new Map<string,{clients:any[];devices:any[];healthy:boolean;sampledAt:Date;controller?:UnifiClient}>();
  await Promise.all(sites.map(async site=>{
    try {
      const config=await getUnifiConfig(); const client=new UnifiClient({...config,site});
      await client.login();
      const [clients,devices]=await Promise.all([client.getClients(true),client.getDevices()]);
      observations.set(site,{clients,devices,healthy:true,sampledAt:new Date(),controller:client});
    }catch(error){
      console.warn('[attendance-monitor] Cannot observe site',site,error instanceof Error?error.message:'Controller unavailable');
      observations.set(site,{clients:[],devices:[],healthy:false,sampledAt:new Date()});
    }
  }));
  for(const candidate of sessions) {
    const source=observations.get(candidate.unifiSite || 'default')!;
    const now=source.sampledAt;
    const devices=source.devices, online=new Set(devices.filter(onlineAccessPoint).map(d=>normalizedMac(d.mac)));
    const targets=(Array.isArray(candidate.targetApMacs)?candidate.targetApMacs as string[]:[]).map(normalizedMac);
    let clients=observedClients(source.clients,devices),roomPresenceHealthy:boolean|undefined;
    if(candidate.ssid==='WIFI PHÒNG HỌP'&&targets.length>0&&targets.length<=2&&source.healthy){
      try{const direct=await readRoomAttendancePresence({site:candidate.unifiSite||'default',ssid:candidate.ssid,targets,devices,clients:source.clients,sampledAt:now});clients=direct.clients;roomPresenceHealthy=direct.healthy;}
      catch{clients=[];roomPresenceHealthy=false;}
    }
    const byMac=new Map(clients.map(c=>[c.mac,c]));
    const targetAps=(targets.length?targets:devices.filter(d=>d.type==='uap' || d.type==='ap').map(d=>normalizedMac(d.mac))).map(mac=>{
      const d=devices.find(d=>normalizedMac(d.mac)===mac);
      return {mac,name:d?.name || d?.model || mac,model:d?.model,status:online.has(mac)?'online':'offline'};
    });
    const healthy=source.healthy && roomPresenceHealthy!==false && online.size>0 && (!targets.length || targets.every(mac=>online.has(mac)));
    // Before startTime only the access enforcement below runs; attendance state starts at startTime.
    if(now>=candidate.startTime) try { await prisma.$transaction(async tx=>{
      await lockAttendanceSession(tx,candidate.id);
      const session=await tx.attendanceSession.findUnique({where:{id:candidate.id},include:{registrations:{include:{intervals:{orderBy:{joinedAt:'asc'}}}}}});
      if(!session || (session.status!=='ACTIVE' && session.status!=='READY'))return;
      if(session.status==='READY' && now>=session.startTime){
        await tx.attendanceSession.update({where:{id:session.id},data:{status:'ACTIVE'}});
        session.status='ACTIVE';
      }
      const settings=await readMeetingSettings(tx,session.id);
      const manualSetting = await tx.systemSetting?.findUnique({
        where: {key: `attendance:manual-present:${session.id}`}, select: {value: true},
      });
      const manual = manualSetting?.value as {version?: number; until?: string; registrationIds?: unknown} | null;
      const manuallyPresent = new Set(manual?.version === 1 && manual.until === 'SESSION_END' && Array.isArray(manual.registrationIds)
        ? manual.registrationIds : []);
      const breaks=settings.breaks || [];
      const ended=now>=session.endTime;
      const cutoff=ended?session.endTime:now;
      const activeBreak=!ended?getActiveBreak(breaks,cutoff):null;
      for(const reg of session.registrations) {
        // Never overwrite a registration/device swap submitted after this source snapshot.
        if(reg.updatedAt>now)continue;
        const roomClient=byMac.get(normalizedMac(reg.primaryMac));
        const observed=roomClient?.reportedAt ? {...roomClient, reportedAt:new Date(Math.max(
          roomClient.reportedAt.getTime(), session.startTime.getTime(), reg.lastSeenAt?.getTime() ?? 0,
        ))} : roomClient;
        const knownAp=normalizedMac(observed?.apMac || reg.currentApMac);
        const lastAbsence = reg.absentStartedAt?.getTime();
        const predatesAbsence = roomClient?.reportedAt && lastAbsence != null &&
          roomClient.reportedAt.getTime() <= Math.max(lastAbsence, reg.lastSeenAt?.getTime() ?? 0);
        const apHealthy=!predatesAbsence && (roomPresenceHealthy!==false||!!observed) && (!observed || (!!observed.apMac && !!observed.ssid)) && source.healthy && online.size>0 && (targets.length===0 || (knownAp && targets.includes(knownAp)?online.has(knownAp):healthy));
        const clampedFirstSeen=reg.firstSeenAt
          ? new Date(Math.max(new Date(reg.firstSeenAt).getTime(),session.startTime.getTime()))
          : null;
        // The administrative transaction opens a PRESENT interval and records
        // the roster. Keep counting that interval until this meeting ends.
        if (!ended && manuallyPresent.has(reg.id) && reg.status === 'PRESENT') {
          const onRoomAp = apHealthy && observed?.ssid === session.ssid &&
            !!observed.apMac && (!targets.length || targets.includes(observed.apMac));
          await tx.attendanceRegistration.update({where:{id:reg.id},data:{
            currentApMac: onRoomAp ? observed!.apMac : null,
            currentRssi: onRoomAp ? observed!.rssi ?? null : null,
            ...(onRoomAp ? {lastSeenAt: observed!.reportedAt ?? cutoff} : {}),
            ...attendanceDurations(reg.intervals,clampedFirstSeen,cutoff,breaks,session.startTime),
          }});
          result.processedRegistrations++;
          continue;
        }
        if(activeBreak){
          // During break time, do not penalize or disconnect attendees; only update durations excluding breaks.
          const intervals=[...reg.intervals];
          const isMatchedOnTargetAp=apHealthy && !!observed && observed.ssid===session.ssid && (targets.length===0 || (observed.apMac && targets.includes(normalizedMac(observed.apMac))));
          const open=intervals.find(i=>!i.leftAt);
          let newStatus=reg.status;
          let absentStartedAt=reg.absentStartedAt;
          let currentApMac=reg.currentApMac;
          let lastSeenAt=reg.lastSeenAt;
          if(isMatchedOnTargetAp && reg.status!=='PRESENT' && (reg.status!=='ALERT_ABSENT'||session.ssid==='WIFI PHÒNG HỌP')){
            if(open){
              const closedLeftAt=new Date(Math.max(open.joinedAt.getTime(),cutoff.getTime()));
              const closed=await tx.attendanceInterval.update({
                where:{id:open.id},
                data:{leftAt:closedLeftAt,durationSeconds:effectiveDurationSeconds(open.joinedAt,closedLeftAt,breaks,session.startTime,closedLeftAt)},
              });
              intervals[intervals.indexOf(open)]=closed;
            }
            currentApMac=observed.apMac || reg.currentApMac;
            intervals.push(await tx.attendanceInterval.create({data:{registrationId:reg.id,status:'PRESENT',joinedAt:cutoff,apMac:currentApMac}}));
            newStatus='PRESENT';
            absentStartedAt=null;
            lastSeenAt=observed.reportedAt ?? cutoff;
          }else if(isMatchedOnTargetAp){
            currentApMac=observed.apMac || reg.currentApMac;
            lastSeenAt=observed.reportedAt ?? cutoff;
          }
          const firstSeenAt=clampedFirstSeen || (newStatus==='PRESENT'?new Date(Math.max(cutoff.getTime(),session.startTime.getTime())):null);
          await tx.attendanceRegistration.update({where:{id:reg.id},data:{
            status:newStatus,
            currentApMac,
            lastSeenAt,
            absentStartedAt,
            currentRssi:observed?.rssi ?? reg.currentRssi,
            primaryIp:observed?.ip || reg.primaryIp,
            firstSeenAt,
            ...attendanceDurations(intervals,firstSeenAt,cutoff,breaks,session.startTime),
          }});
          result.processedRegistrations++;
          continue;
        }
        const openObservation=reg.intervals.find(i=>!i.leftAt);
        const anchor=['TEMPORARY_ABSENT','ALERT_ABSENT','UNKNOWN'].includes(reg.status)?continuousAbsenceStart(reg.intervals,reg.absentStartedAt):reg.absentStartedAt;
        let confirmedStatus=reg.status;
        // Recover an existing warning in the same unbroken absence episode;
        // observation gaps must not generate a second warning for that episode.
        if(anchor&&reg.status!=='ALERT_ABSENT'&&(!reg.absentStartedAt||anchor<reg.absentStartedAt)){
          const alerted=await tx.attendanceLog.findFirst({where:{registrationId:reg.id,type:'ALERT_TRIGGERED',createdAt:{gte:anchor}},select:{id:true}});
          if(alerted)confirmedStatus='ALERT_ABSENT';
        }
        const stableState={...reg,status:confirmedStatus,absentStartedAt:anchor,openIntervalStatus:openObservation?.status} as CurrentRegistrationState;
        const transition=evaluateRegistrationState(stableState,observed,targets,session.ssid,cutoff,session.warningThresholdMinutes,apHealthy,breaks);
        const intervals=[...reg.intervals];
        const open=intervals.find(i=>!i.leftAt);
        if((ended || transition.shouldCloseInterval) && open) {
          const leftAt=ended?cutoff:transition.shouldCloseInterval!.leftAt;
          const closedLeftAt=new Date(Math.max(open.joinedAt.getTime(),leftAt.getTime()));
          const closed=await tx.attendanceInterval.update({where:{id:open.id},data:{leftAt:closedLeftAt,durationSeconds:effectiveDurationSeconds(open.joinedAt,closedLeftAt,breaks,session.startTime,closedLeftAt)}});
          intervals[intervals.indexOf(open)]=closed;
        }
        const nextInterval=transition.shouldOpenInterval || (!open?{status:transition.newStatus==='PRESENT'?'PRESENT':transition.newStatus==='UNKNOWN'?'UNKNOWN':'ABSENT',joinedAt:cutoff,apMac:transition.currentApMac}:null);
        if(!ended && nextInterval && (!open || transition.shouldCloseInterval)) {
          intervals.push(await tx.attendanceInterval.create({data:{registrationId:reg.id,...nextInterval}}));
        }
        const firstSeenAt=clampedFirstSeen || (transition.newStatus==='PRESENT'?new Date(Math.max(cutoff.getTime(),session.startTime.getTime())):null);
        await tx.attendanceRegistration.update({where:{id:reg.id},data:{
          ...(ended?{}:{status:transition.newStatus,currentApMac:transition.currentApMac,lastSeenAt:transition.lastSeenAt,absentStartedAt:transition.absentStartedAt,consecutiveMissCount:transition.consecutiveMissCount,warningCount:transition.newWarningCount,currentRssi:observed?.rssi ?? reg.currentRssi,primaryIp:observed?.ip || reg.primaryIp}),
          firstSeenAt,...attendanceDurations(intervals,firstSeenAt,cutoff,breaks,session.startTime),
        }});
        if(!ended)for(const event of transition.logEvents)await tx.attendanceLog.create({data:{sessionId:session.id,registrationId:reg.id,type:event.type,message:event.message,details:event.details as any || {},createdAt:cutoff}});
        result.processedRegistrations++;
      }
      if(ended){
        await tx.attendanceSession.update({where:{id:session.id},data:{status:'ENDED',endedAt:cutoff}});
        await tx.attendanceLog.create({data:{sessionId:session.id,type:'SESSION_END',message:'Đã kết thúc buổi họp theo thời gian đã thiết lập.',createdAt:cutoff}});
      }else if(source.healthy){
        const registered=new Set(session.registrations.map(r=>normalizedMac(r.primaryMac)));
        for(const client of clients.filter(c=>!registered.has(c.mac) && (!targets.length || targets.includes(c.apMac || '')) && c.ssid===session.ssid && online.has(c.apMac || ''))){
          await tx.attendanceUnregisteredClient.upsert({where:{sessionId_mac:{sessionId:session.id,mac:client.mac}},update:{ip:client.ip,apMac:client.apMac,signal:client.rssi,lastSeenAt:now},create:{sessionId:session.id,mac:client.mac,ip:client.ip,apMac:client.apMac,signal:client.rssi,firstSeenAt:now,lastSeenAt:now}});
          result.unregisteredClientsCount++;
        }
        await tx.attendanceUnregisteredClient.deleteMany({where:{sessionId:session.id,lastSeenAt:{lt:new Date(now.getTime()-15000)}}});
      }
    },{isolationLevel:'ReadCommitted',timeout:30000}); } catch(error) {
      console.warn('[attendance-monitor] Cannot persist meeting snapshot',candidate.id,error instanceof Error?error.message:'Database unavailable');
      await writeAttendanceSync(candidate.id,{sampledAt:now.toISOString(),healthy:false,targetAps,message:'Không lưu được chu kỳ đồng bộ. Dữ liệu trước đó được giữ lại.'});
      await broadcastSessionUpdate(candidate.id,{type:'SYNC_ERROR'});
      continue;
    }
    const settings=initialSettings.get(candidate.id);
    // MikroTik Hotspot meeting SSIDs are enforced by the gateway session worker instead.
    if(settings?.manageRoomWifi&&settings.attendanceEnabled&&candidate.ssid===MEETING_ROOM_SSID&&!isGatewaySsid(candidate.ssid)
      &&targets.length>0&&now<candidate.endTime
      &&source.healthy&&targets.every(mac=>online.has(mac))){
      try{
        const controller=source.controller;
        if(!controller)throw new Error('Controller observation handle unavailable');
        // wlanConfId is optional on a meeting: resolve the room WLAN from the controller instead of skipping enforcement.
        let wlanConfId=candidate.wlanConfId;
        if(!wlanConfId){
          const wlans=await controller.siteRequest('rest/wlanconf') as {data?:Record<string,unknown>[]};
          const room=(Array.isArray(wlans?.data)?wlans.data:[]).filter(w=>String(w.name??w.ssid??'').trim()===MEETING_ROOM_SSID);
          if(room.length!==1||typeof room[0]._id!=='string')throw new Error('Meeting WLAN identity unavailable');
          wlanConfId=room[0]._id;
        }
        const payload=await controller.siteRequest('stat/guest');
        const nativeRows=Array.isArray(payload)?payload:Array.isArray((payload as any)?.data)?(payload as any).data:[];
        const authorizedStations=source.clients.filter(row=>row.isWired!==true&&row.is_wired!==true&&row.connected!==false&&row.authorized===true
          &&String(row.ssid??row.essid??'').trim()===candidate.ssid
          &&targets.includes(normalizedMac(row.apMac??row.ap_mac))
          &&String(row.wlanconf_id??row.wlan_id??'')===wlanConfId);
        const distinct=new Map<string,any[]>();
        for(const station of authorizedStations){const mac=normalizedMac(station.mac??station.macAddress);if(!mac)continue;distinct.set(mac,[...(distinct.get(mac)||[]),station]);}
        for(const [mac,rows] of distinct){
          const station=rows[0],apMac=normalizedMac(station.apMac??station.ap_mac);
          if(rows.length!==1)continue;
          const activeGrants=nativeRows.filter((grant:any)=>normalizedMac(grant.mac)===mac&&grant.expired===false);
          const liveMeeting=await prisma.attendanceSession.findUnique({where:{id:candidate.id},select:{status:true,endTime:true,ssid:true,wlanConfId:true,targetApMacs:true,unifiSite:true}});
          if(!liveMeeting||!['ACTIVE','READY'].includes(liveMeeting.status)||new Date(liveMeeting.endTime)<=new Date()
            ||liveMeeting.ssid!==candidate.ssid||(liveMeeting.wlanConfId??wlanConfId)!==wlanConfId
            ||(liveMeeting.unifiSite||'default')!==(candidate.unifiSite||'default'))continue;
          const freshTargets=Array.isArray(liveMeeting.targetApMacs)?liveMeeting.targetApMacs.map(normalizedMac):[];
          const freshSettings=await readMeetingSettings(prisma,candidate.id);
          const registration=await prisma.attendanceRegistration.findFirst({where:{sessionId:candidate.id,primaryMac:mac},select:{status:true}});
          const observation={managed:freshSettings.manageRoomWifi&&freshSettings.attendanceEnabled,sessionActive:new Date()<liveMeeting.endTime,
            controllerHealthy:source.healthy,apOnline:online.has(apMac),targetAp:freshTargets.includes(apMac),ssidMatches:String(station.ssid??station.essid??'').trim()===liveMeeting.ssid,
            wlanMatches:String(station.wlanconf_id??station.wlan_id??'')===wlanConfId,stationAuthorized:station.authorized===true,
            activeNativeGrantCount:activeGrants.length,attendanceStatus:registration?.status};
          if(!shouldRevokeMeetingGuestAccess(observation)||await hasMeetingGuestAdmission(candidate.id,mac))continue;
          const enforcementKey=`attendance:enforce:${candidate.id}:${mac.replace(/:/g,'')}`;
          let claimed=false;
          try{claimed=await redis.set(enforcementKey,'1','EX',15,'NX')==='OK';}catch{}
          if(!claimed)continue;
          try{
            if(await hasMeetingGuestAdmission(candidate.id,mac))continue;
            const admitted=await prisma.attendanceRegistration.findFirst({where:{sessionId:candidate.id,primaryMac:mac},select:{id:true}});
            if(admitted)continue;
            const revoked=await controller.unauthorizeGuest(mac);
            if(!revoked)continue;
            // Native revoke leaves the AP's guest_authorized_mac entry forwarding; purge it on this room AP (F-81f646ccdb).
            try{
              const [{resolveConnection},{clearUniFiGuestCache}]=await Promise.all([import('@/lib/network/connections'),import('@/lib/network/unifi-guest-cache')]);
              const connection=await resolveConnection('UNIFI');
              const left=await clearUniFiGuestCache(controller,{campaignId:'meeting_'+candidate.id,connectionId:connection.id,site:candidate.unifiSite||'default',wlanId:wlanConfId,ssid:candidate.ssid,mac,apMac},[apMac]);
              if(left.length)console.warn('[attendance-monitor] Room AP cache purge pending',{sessionId:candidate.id,client:mac.slice(-5),apMac});
            }catch(error){console.warn('[attendance-monitor] Room AP cache purge failed',candidate.id,error instanceof Error?error.message:'AP unavailable');}
            const latest=await prisma.attendanceRegistration.findFirst({where:{sessionId:candidate.id,primaryMac:mac},select:{status:true}});
            if(meetingAttendanceComplete(latest?.status))continue;
            await controller.kickClient(mac);
            console.info('[attendance-monitor] Revoked unregistered meeting guest access',{sessionId:candidate.id,client:mac.slice(-5),apMac});
          }catch(error){console.warn('[attendance-monitor] Could not revoke an ineligible meeting grant',candidate.id,error instanceof Error?error.message:'Controller command failed');}
        }
      }catch(error){console.warn('[attendance-monitor] Meeting access enforcement skipped because live evidence was incomplete',candidate.id,error instanceof Error?error.message:'Controller unavailable');}
    }
    let message = 'Đã nhận dữ liệu từ UniFi Controller.';
    if (!source.healthy) message = 'Không kết nối được UniFi Controller; không tính thời gian này là vắng.';
    else if (!healthy) {
      message = roomPresenceHealthy === false && targets.every(mac => online.has(mac))
        ? 'AP phòng họp đang trực tuyến. Chưa đủ dữ liệu thiết bị để xác nhận tất cả đại biểu.'
        : 'Một hoặc nhiều AP chưa xác nhận trực tuyến.';
    }
    await writeAttendanceSync(candidate.id,{sampledAt:now.toISOString(),healthy,targetAps,message});
    await broadcastSessionUpdate(candidate.id,{type:'TICK_UPDATE',sessionId:candidate.id,timestamp:now.toISOString()});
  }
  return result;
}
