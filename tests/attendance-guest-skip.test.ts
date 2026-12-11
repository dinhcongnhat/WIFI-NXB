import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const mocks=vi.hoisted(()=>({inspect:vi.fn(async()=>({liveVerified:true})),store:new Map<string,string>(),db:{attendanceSession:{findMany:vi.fn()},attendanceRegistration:{findFirst:vi.fn()},attendanceUnregisteredClient:{deleteMany:vi.fn()},campaign:{findFirst:vi.fn(),findUnique:vi.fn(),findMany:vi.fn()},template:{findFirst:vi.fn(),findUnique:vi.fn()},systemSetting:{findUnique:vi.fn(),upsert:vi.fn(async(_args?:any)=>({}))},wifiUser:{upsert:vi.fn()},log:{create:vi.fn()}}}));
vi.mock('@/lib/prisma',()=>({prisma:mocks.db}));
vi.mock('@/lib/network/campaign-hotspot',async importOriginal=>({...await importOriginal<typeof import('@/lib/network/campaign-hotspot')>(),inspectUnifiPortal:mocks.inspect}));
vi.mock('@/lib/redis',()=>({redis:{get:vi.fn(async(k:string)=>mocks.store.get(k)||null),set:vi.fn(async(k:string,v:string)=>{mocks.store.set(k,v);return 'OK';})},isVideoWatched:vi.fn(async()=>false)}));
import {resolvePortalRuntime,resolveAttendanceContext} from '@/lib/attendance/runtime';
import {hasAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
import {POST} from '@/app/api/attendance/portal/skip/route';
const now=new Date();
const meeting={id:'meeting',ssid:'WIFI PHÒNG HỌP',status:'ACTIVE',startTime:new Date(+now-60000),endTime:new Date(+now+3600000),unifiSite:'default',targetApMacs:['a4:f8:ff:32:b4:b7'],templateId:'template',campaignId:null};
const context={mac:'aa:bb:cc:dd:ee:ff',ssid:meeting.ssid,apMac:meeting.targetApMacs[0],unifiSite:'default'};
// The route's import chain loads @prisma/client, which reads the repo .env; DHCP source binding is covered elsewhere.
beforeEach(()=>{vi.stubEnv('PORTAL_SOURCE_BINDING_ENABLED','false');vi.clearAllMocks();mocks.store.clear();mocks.db.attendanceSession.findMany.mockResolvedValue([meeting]);mocks.db.attendanceRegistration.findFirst.mockResolvedValue(null);mocks.db.template.findUnique.mockResolvedValue({id:'template',publishedRevision:{id:'revision',layoutJson:{elements:[{type:'attendance_gate',enabled:true},{type:'video_gate',enabled:true}]}}});mocks.db.systemSetting.findUnique.mockResolvedValue(null);mocks.db.campaign.findMany.mockResolvedValue([]);});
const request=(body:unknown)=>new NextRequest('http://localhost/api/attendance/portal/skip',{method:'POST',body:JSON.stringify(body)});
describe('signed attendance guest skip',()=>{
 it('attests only the exact signed context without a registration or video completion',async()=>{const runtime=await resolvePortalRuntime(mocks.db as any,context);const response=await POST(request({...context,portalSessionId:runtime.portalSessionId}));expect(response.status).toBe(200);expect(await hasAttendanceGuestSkip(runtime.portalSessionId)).toBe(true);expect(await hasAttendanceGuestSkip(runtime.portalSessionId+'changed')).toBe(false);expect(mocks.db.wifiUser.upsert).not.toHaveBeenCalled();expect(Array.from(mocks.store.keys()).some(k=>k.startsWith('video:'))).toBe(false);});
 // Policy 16/11 15:03: a guest may explicitly continue as a guest on the managed meeting WLAN; the role is persisted, no Internet is granted here.
 it('persists an explicit guest choice on a managed meeting SSID without granting Internet',async()=>{mocks.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key==='attendance:meeting:meeting'?{value:{version:1,attendanceEnabled:true,manageRoomWifi:true}}:null);const runtime=await resolvePortalRuntime(mocks.db as any,context);const response=await POST(request({...context,portalSessionId:runtime.portalSessionId}));expect(response.status).toBe(200);expect(mocks.db.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({where:{key:'attendance:guest-record:meeting:'+context.mac}}));expect(mocks.db.wifiUser.upsert).not.toHaveBeenCalled();});
 it('F-d1c55660c2: refuses to attest a guest skip without a live UniFi association on the signed AP',async()=>{const runtime=await resolvePortalRuntime(mocks.db as any,context);mocks.inspect.mockRejectedValueOnce(Object.assign(new (await import('@/lib/network/campaign-hotspot-policy')).CampaignHotspotError('WiFi location changed',409)));const response=await POST(request({...context,portalSessionId:runtime.portalSessionId}));expect(response.status).toBe(409);expect(mocks.store.size).toBe(0);expect(mocks.db.systemSetting.upsert).not.toHaveBeenCalled();});
 it('F-64c7913f22: a persisted guest choice does not survive a Reset WiFi generation or a new published revision',async()=>{
  const settings=new Map<string,any>([['attendance:meeting:meeting',{version:1,attendanceEnabled:true,manageRoomWifi:true}]]);
  mocks.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>settings.has(where.key)?{value:settings.get(where.key)}:null);
  mocks.db.systemSetting.upsert.mockImplementation(async({where,create}:any)=>{settings.set(where.key,create.value);return {};});
  const runtime=await resolvePortalRuntime(mocks.db as any,context);
  expect((await POST(request({...context,portalSessionId:runtime.portalSessionId}))).status).toBe(200);
  expect((await resolvePortalRuntime(mocks.db as any,context)).isGuest).toBe(true);
  const key='attendance:guest-record:meeting:'+context.mac;
  settings.set(key,{...settings.get(key),resetEpoch:'before-reset'});
  expect((await resolvePortalRuntime(mocks.db as any,context)).isGuest).toBe(false);
  settings.set(key,{...settings.get(key),resetEpoch:'',revisionId:'old-revision'});
  expect((await resolvePortalRuntime(mocks.db as any,context)).isGuest).toBe(false);
 });
 it('rejects forged sessions and a different device',async()=>{const runtime=await resolvePortalRuntime(mocks.db as any,context);expect((await POST(request({...context,portalSessionId:'forged'}))).status).toBe(400);expect((await POST(request({...context,mac:'ff:ee:dd:cc:bb:aa',portalSessionId:runtime.portalSessionId}))).status).toBe(400);expect(mocks.store.size).toBe(0);});
 it('never selects a scoped meeting when the AP is missing or different',async()=>{expect((await resolveAttendanceContext(mocks.db as any,{...context,apMac:undefined})).session).toBeNull();expect((await resolveAttendanceContext(mocks.db as any,{...context,apMac:'aa:bb:cc:dd:ee:ff'})).session).toBeNull();});
 it('disables attendance for a meeting whose explicit toggle is off',async()=>{mocks.db.systemSetting.findUnique.mockResolvedValue({value:{version:1,attendanceEnabled:false,manageRoomWifi:true}});expect((await resolveAttendanceContext(mocks.db as any,context)).session).toBeNull();});
});
