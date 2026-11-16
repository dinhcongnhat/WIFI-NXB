import {recordMeetingGuest} from './meeting-guests';
import {createHash} from 'node:crypto';
import {redis} from '@/lib/redis';
import {cleanMac,readPortalSessionId} from './runtime';
const key=(signedSession:string)=>`attendance:skip:${createHash('sha256').update(signedSession).digest('hex')}`;
const guestKey=(sessionId:string,mac:string)=>`attendance:guest:${sessionId}:${cleanMac(mac)}`;
/** Server attestation is bound to the complete signed session, including revision, AP, MAC and reset epoch. */
export async function attestAttendanceGuestSkip(signedSession:string,endTime:Date):Promise<void>{
 const signed=readPortalSessionId(signedSession);
 if(!signed?.attendanceSessionId||!signed.mac)throw new Error('Signed attendance session required');
 const ttl=Math.max(1,Math.min(86400,Math.ceil((endTime.getTime()-Date.now())/1000)));
 await recordMeetingGuest(signed,Date.now()+ttl*1000);
 await redis.set(key(signedSession),'1','EX',ttl);
 await redis.set(guestKey(signed.attendanceSessionId,signed.mac),'1','EX',ttl);
}
export async function hasAttendanceGuestSkip(signedSession:string):Promise<boolean>{try{return !!signedSession&&(await redis.get(key(signedSession)))==='1';}catch{return false;}}
export async function isAttendanceGuest(sessionId:string,mac:string):Promise<boolean>{try{return (await redis.get(guestKey(sessionId,mac)))==='1';}catch{return false;}}
