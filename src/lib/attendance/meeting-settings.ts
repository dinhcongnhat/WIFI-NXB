import type {PrismaClient,Prisma} from '@prisma/client';
const makeBreakId=()=>globalThis.crypto?.randomUUID?.()??`break-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
export const MEETING_ROOM_SSID='WIFI PHÒNG HỌP';
export const MEETING_DAILY_SSID='NXBST-2026';
// 17/11/2026: the room runs on T11-2 only (ch149/40 MHz); T11-1 (a4:f8:ff:32:c5:58)
// is switched off and removed from the meeting AP group at the administrator's request.
export const MEETING_ROOM_APS=[{mac:'a4:f8:ff:32:b4:b7',name:'PHÒNG HỌP T11 - 2'}] as const;
export const MEETING_SUPPRESSED_APS=[{mac:'a4:f8:ff:32:d0:b0',name:'HL - T11'},{mac:'70:a7:41:eb:a1:49',name:'T11-P.TrưngBày'}] as const;
export const meetingSettingsKey=(id:string)=>`attendance:meeting:${id}`;
export interface MeetingBreak {id:string;startedAt:string;endedAt:string;durationMinutes:number}
export interface MeetingSettings {version:1;attendanceEnabled:boolean;manageRoomWifi:boolean;breaks?:MeetingBreak[]}
type Db=Partial<Pick<PrismaClient,'systemSetting'>>;
const fallbackBreaks=new Map<string,MeetingBreak[]>();
export function parseMeetingBreaks(raw:unknown):MeetingBreak[]{
 if(!Array.isArray(raw))return [];
 return raw
  .filter((b):b is Record<string,unknown>=>!!b&&typeof b==='object'&&typeof b.startedAt==='string'&&typeof b.endedAt==='string')
  .map((b,idx)=>{
   const start=new Date(b.startedAt as string),end=new Date(b.endedAt as string);
   const duration=typeof b.durationMinutes==='number'&&Number.isFinite(b.durationMinutes)?Math.max(1,Math.round(b.durationMinutes)):Math.max(1,Math.round((end.getTime()-start.getTime())/60000));
   return {id:typeof b.id==='string'&&b.id?b.id:`break-${idx+1}`,startedAt:start.toISOString(),endedAt:end.toISOString(),durationMinutes:duration};
  })
  .filter(b=>Number.isFinite(Date.parse(b.startedAt))&&Number.isFinite(Date.parse(b.endedAt))&&Date.parse(b.endedAt)>Date.parse(b.startedAt));
}
export function getActiveBreak(breaks?:MeetingBreak[],now=new Date()):MeetingBreak|null{
 if(!breaks?.length)return null;
 const t=now.getTime();
 return breaks.find(b=>Date.parse(b.startedAt)<=t&&Date.parse(b.endedAt)>t)||null;
}
/** Missing settings retain the behavior of existing meetings. Only newly created room meetings own WiFi changes. */
export async function readMeetingSettings(db:Db,id:string):Promise<MeetingSettings>{
 const value=(await db.systemSetting?.findUnique({where:{key:meetingSettingsKey(id)}}))?.value as Record<string,unknown>|undefined;
 const breaks=parseMeetingBreaks(value?.breaks??(!db.systemSetting?fallbackBreaks.get(id):undefined));
 return {version:1,attendanceEnabled:value?.attendanceEnabled!==false,manageRoomWifi:value?.manageRoomWifi===true,...(breaks.length?{breaks}:{})};
}
export async function writeMeetingSettings(db:Db,id:string,settings:MeetingSettings):Promise<void>{
 if(settings.breaks?.length)fallbackBreaks.set(id,settings.breaks);else fallbackBreaks.delete(id);
 if(!db.systemSetting)throw new Error('Meeting settings store unavailable');
 const key=meetingSettingsKey(id),value=settings as unknown as Prisma.InputJsonValue;
 await db.systemSetting.upsert({where:{key},create:{key,value},update:{value}});
}
export function rememberFallbackMeetingSettings(id:string,settings:MeetingSettings):void{
 if(settings.breaks?.length)fallbackBreaks.set(id,settings.breaks);else fallbackBreaks.delete(id);
}
export function meetingSettingsInput(body:Record<string,unknown>,previous?:MeetingSettings,now=new Date()):MeetingSettings{
 if(body.attendanceEnabled!==undefined&&typeof body.attendanceEnabled!=='boolean')throw new Error('Công tắc điểm danh không hợp lệ.');
 let breaks=parseMeetingBreaks(body.breaks!==undefined?body.breaks:previous?.breaks);
 if(body.endBreakNow===true){
  const t=now.getTime();
  breaks=breaks
   .filter(b=>Date.parse(b.startedAt)<t)
   .map(b=>Date.parse(b.endedAt)>t?{...b,endedAt:now.toISOString(),durationMinutes:Math.max(1,Math.round((t-Date.parse(b.startedAt))/60000))}:b)
   .filter(b=>Date.parse(b.endedAt)>Date.parse(b.startedAt));
 }
 if(body.breakDurationMinutes!==undefined&&body.breakDurationMinutes!==null){
  const mins=Number(body.breakDurationMinutes);
  if(!Number.isInteger(mins)||mins<1||mins>240)throw new Error('Thời gian giải lao phải từ 1 đến 240 phút.');
  const start=typeof body.breakStartTime==='string'&&body.breakStartTime?new Date(body.breakStartTime):now;
  if(!Number.isFinite(start.getTime()))throw new Error('Thời gian bắt đầu giải lao không hợp lệ.');
  const end=new Date(start.getTime()+mins*60000);
  const startMs=start.getTime();
  // Replace any currently active break at startMs or append a new break window
  const filtered=breaks.filter(b=>!(Date.parse(b.startedAt)<=startMs&&Date.parse(b.endedAt)>startMs));
  breaks=[...filtered,{id:makeBreakId(),startedAt:start.toISOString(),endedAt:end.toISOString(),durationMinutes:mins}];
 }
 return {
  version:1,
  attendanceEnabled:body.attendanceEnabled===undefined?previous?.attendanceEnabled??true:body.attendanceEnabled as boolean,
  manageRoomWifi:previous?.manageRoomWifi??true,
  ...(breaks.length?{breaks}:{}),
 };
}

export function enforceManagedMeetingScope(data:{ssid:string;targetApMacs:string[]},settings:MeetingSettings):void{
 if(!settings.manageRoomWifi)return;
 if(data.ssid.trim()!==MEETING_ROOM_SSID)throw new Error(`Buổi họp dùng SSID ${MEETING_ROOM_SSID}.`);
 data.ssid=MEETING_ROOM_SSID;
 data.targetApMacs=MEETING_ROOM_APS.map(ap=>ap.mac);
}
