import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const mocks=vi.hoisted(()=>({store:new Map<string,string>(),db:{attendanceSession:{findMany:vi.fn()},attendanceRegistration:{findFirst:vi.fn()},attendanceUnregisteredClient:{deleteMany:vi.fn()},campaign:{findFirst:vi.fn(),findUnique:vi.fn()},template:{findFirst:vi.fn(),findUnique:vi.fn()},systemSetting:{findUnique:vi.fn()},wifiUser:{upsert:vi.fn()},log:{create:vi.fn()}}}));
vi.mock('@/lib/prisma',()=>({prisma:mocks.db}));
vi.mock('@/lib/redis',()=>({redis:{get:vi.fn(async(k:string)=>mocks.store.get(k)||null),set:vi.fn(async(k:string,v:string)=>{mocks.store.set(k,v);return 'OK';})},isVideoWatched:vi.fn(async()=>false)}));
import {resolvePortalRuntime,resolveAttendanceContext} from '@/lib/attendance/runtime';
import {hasAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
import {POST} from '@/app/api/attendance/portal/skip/route';
const now=new Date();
const meeting={id:'meeting',ssid:'WIFI PHÒNG HỌP',status:'ACTIVE',startTime:new Date(+now-60000),endTime:new Date(+now+3600000),unifiSite:'default',targetApMacs:['a4:f8:ff:32:b4:b7'],templateId:'template',campaignId:null};
const context={mac:'aa:bb:cc:dd:ee:ff',ssid:meeting.ssid,apMac:meeting.targetApMacs[0],unifiSite:'default'};
beforeEach(()=>{vi.clearAllMocks();mocks.store.clear();mocks.db.attendanceSession.findMany.mockResolvedValue([meeting]);mocks.db.attendanceRegistration.findFirst.mockResolvedValue(null);mocks.db.template.findUnique.mockResolvedValue({id:'template',publishedRevision:{id:'revision',layoutJson:{elements:[{type:'attendance_gate',enabled:true},{type:'video_gate',enabled:true}]}}});mocks.db.systemSetting.findUnique.mockResolvedValue(null);});
const request=(body:unknown)=>new NextRequest('http://localhost/api/attendance/portal/skip',{method:'POST',body:JSON.stringify(body)});
describe('signed attendance guest skip',()=>{
 it('attests only the exact signed context without a registration or video completion',async()=>{const runtime=await resolvePortalRuntime(mocks.db as any,context);const response=await POST(request({...context,portalSessionId:runtime.portalSessionId}));expect(response.status).toBe(200);expect(await hasAttendanceGuestSkip(runtime.portalSessionId)).toBe(true);expect(await hasAttendanceGuestSkip(runtime.portalSessionId+'changed')).toBe(false);expect(mocks.db.wifiUser.upsert).not.toHaveBeenCalled();expect(Array.from(mocks.store.keys()).some(k=>k.startsWith('video:'))).toBe(false);});
 it('rejects forged sessions and a different device',async()=>{const runtime=await resolvePortalRuntime(mocks.db as any,context);expect((await POST(request({...context,portalSessionId:'forged'}))).status).toBe(400);expect((await POST(request({...context,mac:'ff:ee:dd:cc:bb:aa',portalSessionId:runtime.portalSessionId}))).status).toBe(400);expect(mocks.store.size).toBe(0);});
 it('never selects a scoped meeting when the AP is missing or different',async()=>{expect((await resolveAttendanceContext(mocks.db as any,{...context,apMac:undefined})).session).toBeNull();expect((await resolveAttendanceContext(mocks.db as any,{...context,apMac:'aa:bb:cc:dd:ee:ff'})).session).toBeNull();});
 it('disables attendance for a meeting whose explicit toggle is off',async()=>{mocks.db.systemSetting.findUnique.mockResolvedValue({value:{version:1,attendanceEnabled:false,manageRoomWifi:true}});expect((await resolveAttendanceContext(mocks.db as any,context)).session).toBeNull();});
});
