import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {normalizeMac} from '@/lib/network/campaign-hotspot-policy';
export const meetingGuestPrefix=(sessionId:string)=>`attendance:guest-record:${sessionId}:`;
export interface MeetingGuestRecord {version:1;sessionId:string;mac:string;apMac:string;acceptedAt:string;expiresAt:number}
export async function hasMeetingGuestAdmission(sessionId:string,mac:string):Promise<boolean>{
 const normalized=normalizeMac(mac);
 // A missing attestation never implies guest status. The record is written
 // only by the signed, source-checked explicit guest-choice endpoint.
 const row=await prisma.systemSetting.findUnique({where:{key:meetingGuestPrefix(sessionId)+normalized}});
 const value=row?.value as unknown as MeetingGuestRecord|undefined;
 if(value?.version===1&&value.sessionId===sessionId&&value.mac===normalized&&value.expiresAt>Date.now())return true;
 try{return await redis.get(`attendance:guest:${sessionId}:${normalized}`)==='1';}catch{return false;}
}
export async function recordMeetingGuest(input:{attendanceSessionId:string;mac:string;apMac:string},expiresAt:number):Promise<void>{
 const mac=normalizeMac(input.mac),sessionId=input.attendanceSessionId;
 const key=meetingGuestPrefix(sessionId)+mac;
 const value={version:1,sessionId,mac,apMac:normalizeMac(input.apMac),acceptedAt:new Date().toISOString(),expiresAt};
 await prisma.systemSetting.upsert({where:{key},create:{key,value},update:{value}});
}
