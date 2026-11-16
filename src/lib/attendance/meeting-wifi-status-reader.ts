import {MEETING_WIFI_STATUS_KEY,meetingWifiStatusForSession,type MeetingWifiSnapshot,type MeetingWifiSession} from './meeting-wifi-status';
import type {MeetingWifiStatusDto} from '@/types/attendance';
export async function readMeetingWifiSnapshot():Promise<MeetingWifiSnapshot|null>{
 try {const {redis}=await import('@/lib/redis');const raw=await redis.get(MEETING_WIFI_STATUS_KEY);return raw?JSON.parse(raw):null;}catch{return null;}
}
export async function readMeetingWifiStatus(session:MeetingWifiSession):Promise<MeetingWifiStatusDto>{return meetingWifiStatusForSession(session,await readMeetingWifiSnapshot());}
