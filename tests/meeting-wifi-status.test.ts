import {describe,it,expect} from 'vitest';
import {meetingWifiStatusForSession} from '@/lib/attendance/meeting-wifi-status';
const session={id:'m1',unifiSite:'default',status:'ACTIVE',manageRoomWifi:true};
const now=new Date('2026-11-11T01:00:00Z');
const snapshot=(owners=['m1'],lastRunAt=now.toISOString())=>({status:'ok',lastRunAt,sites:[{site:'default',status:'active',owners,updatedAt:lastRunAt}]});
describe('per-session room WiFi readiness',()=>{
 it('does not claim ready from database ACTIVE alone',()=>{expect(meetingWifiStatusForSession(session,null,now).status).toBe('preparing');});
 it('requires fresh controller confirmation and matching ownership',()=>{expect(meetingWifiStatusForSession(session,snapshot(),now).status).toBe('active');expect(meetingWifiStatusForSession(session,snapshot(['other']),now).status).toBe('preparing');expect(meetingWifiStatusForSession(session,snapshot(['m1'],'2026-11-11T00:50:00Z'),now).status).toBe('blocked');});
 it('reports restoration and blocked errors for ended owners',()=>{expect(meetingWifiStatusForSession({...session,status:'ENDED'},{...snapshot(),sites:[{site:'default',status:'restoring',owners:[],message:'Restoring APs'}]},now)).toMatchObject({status:'restoring',message:'Restoring APs'});});
});
