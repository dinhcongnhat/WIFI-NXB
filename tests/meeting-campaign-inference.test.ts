import {beforeEach,expect,it,vi} from 'vitest';
import {readEffectiveMeetingCampaigns} from '@/lib/attendance/runtime';
import {withMeetingCampaigns} from '@/lib/attendance/meeting-campaign';
const now=new Date('2026-11-16T16:45:00Z');
const template={id:'tpl',publishedRevision:{id:'rev',layoutJson:{}}};
const session={id:'s1',name:'Họp',ssid:'WIFI PHÒNG HỌP',unifiSite:'default',status:'ACTIVE',startTime:new Date('2026-11-17T01:30:00Z'),endTime:new Date('2099-12-31T23:59:59Z'),campaignId:null,campaign:null,templateId:'tpl',template,wlanConfId:null,createdAt:now,updatedAt:now};
const room={id:'room',name:'PHÒNG HỌP TẦNG 11',ssid:'WIFI PHÒNG HỌP',unifiSite:'default',wlanConfId:'w-room',active:true,startTime:new Date('2026-11-03'),endTime:new Date('2099-12-31'),redirectUrl:'https://example.org/',template};
let db:any;
beforeEach(()=>{db={
 attendanceSession:{findMany:vi.fn(async()=>[session])},
 campaign:{findUnique:vi.fn(),findMany:vi.fn(async()=>[room])},
 template:{findUnique:vi.fn()},attendanceRegistration:{},
 systemSetting:{findUnique:vi.fn(async()=>({value:{version:1,manageRoomWifi:true,attendanceEnabled:true}}))},
};});
it('links an unlinked managed meeting to the single room campaign so the meeting owns the SSID',async()=>{
 const [meeting]=await readEffectiveMeetingCampaigns(db,now);
 expect(meeting).toMatchObject({id:'meeting_s1',sourceCampaignId:'room',wlanConfId:'w-room',redirectUrl:'https://example.org/'});
 // The ordinary room campaign is shadowed instead of matching the WLAN as well.
 expect(withMeetingCampaigns([room] as any,[meeting]).map(c=>c.id)).toEqual(['meeting_s1']);
});
it('does not guess when several campaigns target the room SSID',async()=>{
 db.campaign.findMany.mockResolvedValue([room,{...room,id:'other'}]);
 const [meeting]=await readEffectiveMeetingCampaigns(db,now);
 expect(meeting.sourceCampaignId).toBeNull();
});
it('ignores a same-name campaign on another site',async()=>{
 db.campaign.findMany.mockResolvedValue([{...room,unifiSite:'branch'}]);
 const [meeting]=await readEffectiveMeetingCampaigns(db,now);
 expect(meeting.sourceCampaignId).toBeNull();
});
it('keeps an explicit link unchanged',async()=>{
 db.attendanceSession.findMany.mockResolvedValue([{...session,campaignId:'room',campaign:room}]);
 const [meeting]=await readEffectiveMeetingCampaigns(db,now);
 expect(meeting.sourceCampaignId).toBe('room');expect(db.campaign.findMany).not.toHaveBeenCalled();
});
