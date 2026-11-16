import {redis} from '@/lib/redis';
import {meetingGuestPrefix,type MeetingGuestRecord} from './meeting-guests';
import {readMeetingWifiStatus} from './meeting-wifi-status-reader';
import {readMeetingSettings} from './meeting-settings';
import { prisma } from '@/lib/prisma';
import { readAttendanceSync } from './sync-health';
import { isAttendanceTemplateReady } from './runtime';
export async function attendanceSessionView(id:string) {
  const session=await prisma.attendanceSession.findUnique({where:{id},include:{
    template:{select:{id:true,name:true,publishedRevisionId:true,publishedRevision:{select:{layoutJson:true}}}},
    campaign:{select:{id:true,name:true,ssid:true,template:{select:{id:true,name:true,publishedRevisionId:true,publishedRevision:{select:{layoutJson:true}}}}}},
    registrations:{orderBy:{createdAt:'desc'},include:{intervals:{orderBy:{joinedAt:'desc'},take:20},deviceHistories:{orderBy:{createdAt:'desc'},take:10}}},
    logs:{orderBy:{createdAt:'desc'},take:100},unregisteredClients:{orderBy:{lastSeenAt:'desc'},take:100},
  }});
  if(!session)return null;
  const sync=await readAttendanceSync(id,session.status==='ACTIVE');
  const template=session.template || session.campaign?.template;
  const {targetAps,...syncStats}=sync;
  const {template:unusedTemplate,campaign:unusedCampaign,...rest}=session;
  const registrations=session.registrations.map(registration=>{
    const visible={...registration};
    Reflect.deleteProperty(visible,'identityKey');
    return visible;
  });
  const guestRecords=await prisma.systemSetting.findMany({where:{key:{startsWith:meetingGuestPrefix(id)}},select:{value:true},take:1000});
  const acceptedGuests=guestRecords.map(r=>r.value as unknown as MeetingGuestRecord).filter(g=>g?.version===1&&g.sessionId===id&&typeof g.mac==='string');
  const guestMacs=new Set(acceptedGuests.map(g=>g.mac));
  // Preserve classification for legacy explicit guest choices still in Redis.
  if(session.unregisteredClients.length){
    const flags=await redis.mget(...session.unregisteredClients.map(c=>`attendance:guest:${id}:${c.mac}`)).catch(()=>[]);
    session.unregisteredClients.forEach((client,index)=>{if(flags[index]==='1')guestMacs.add(client.mac);});
  }
  const registeredMacs=new Set(session.registrations.map(r=>r.primaryMac));
  const byMac=new Map(session.unregisteredClients.map(c=>[c.mac,c]));
  const guestClients=[...guestMacs].filter(mac=>!registeredMacs.has(mac)).map(mac=>{
    const seen=byMac.get(mac),accepted=acceptedGuests.find(g=>g.mac===mac);
    return {id:`guest:${id}:${mac}`,mac,ip:seen?.ip??null,apMac:seen?.apMac??accepted?.apMac??null,lastSeenAt:seen?.lastSeenAt??null,acceptedAt:accepted?.acceptedAt??null,isConnected:!!seen&&Date.now()-seen.lastSeenAt.getTime()<30000};
  });
  const unregisteredClients=session.unregisteredClients.filter(c=>!guestMacs.has(c.mac)&&!registeredMacs.has(c.mac));
  const settings=await readMeetingSettings(prisma,id);
  const wifiStatus=await readMeetingWifiStatus({...session,...settings});
  return {...rest,registrations,unregisteredClients,guestClients,...settings,wifiStatus,templateName:template?.name || null,effectiveTemplateId:template?.id || null,campaignName:session.campaign?.name || null,
    templateReadiness:{published:!!template?.publishedRevisionId,attendanceReady:!!template?.publishedRevision && isAttendanceTemplateReady(template.publishedRevision.layoutJson)},targetAps,
    stats:{totalRegistered:session.registrations.length,presentCount:session.registrations.filter(r=>r.status==='PRESENT').length,temporaryAbsentCount:session.registrations.filter(r=>r.status==='TEMPORARY_ABSENT').length,alertAbsentCount:session.registrations.filter(r=>r.status==='ALERT_ABSENT').length,unknownCount:session.registrations.filter(r=>r.status==='UNKNOWN').length,unregisteredCount:unregisteredClients.length,guestCount:guestClients.length,totalWarnings:session.registrations.reduce((sum,r)=>sum+r.warningCount,0),...syncStats},
  };
}
