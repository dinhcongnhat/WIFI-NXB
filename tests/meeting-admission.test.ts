import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({sessions:vi.fn(),registration:vi.fn(),settings:vi.fn(),guest:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{attendanceSession:{findMany:m.sessions},attendanceRegistration:{findFirst:m.registration}}}));
vi.mock('@/lib/attendance/meeting-settings',()=>({readMeetingSettings:m.settings}));
vi.mock('@/lib/attendance/meeting-guests',()=>({hasMeetingGuestAdmission:m.guest}));
import {assertManagedMeetingAdmission} from '@/lib/attendance/meeting-admission';
const scope={campaignId:'meeting_s1',site:'default',ssid:'WIFI PHÒNG HỌP',mac:'aa:bb:cc:dd:ee:ff',apMac:'a4:f8:ff:32:b4:b7'};
beforeEach(()=>{vi.resetAllMocks();m.settings.mockResolvedValue({manageRoomWifi:true,attendanceEnabled:true});m.guest.mockResolvedValue(false);
 m.sessions.mockResolvedValue([{id:'s1',targetApMacs:['a4:f8:ff:32:b4:b7','a4:f8:ff:32:c5:58']}]);});
it('admits a registered early check-in before the meeting start time (17/11 incident)',async()=>{
 m.registration.mockResolvedValue({id:'r1'});
 await expect(assertManagedMeetingAdmission(scope)).resolves.toBe(true);
 const where=m.sessions.mock.calls[0][0].where;
 expect(where.startTime).toBeUndefined();expect(where.status).toEqual({in:['ACTIVE','READY']});expect(where.endTime).toBeDefined();
});
it('still requires registration or an explicit guest choice',async()=>{
 m.registration.mockResolvedValue(null);
 await expect(assertManagedMeetingAdmission(scope)).rejects.toMatchObject({status:403});
 m.guest.mockResolvedValue(true);
 await expect(assertManagedMeetingAdmission(scope)).resolves.toBe(true);
});
it('rejects a signed campaign that is not the managed meeting',async()=>{
 m.registration.mockResolvedValue({id:'r1'});
 await expect(assertManagedMeetingAdmission({...scope,campaignId:'meeting_other'})).rejects.toMatchObject({status:403});
});
