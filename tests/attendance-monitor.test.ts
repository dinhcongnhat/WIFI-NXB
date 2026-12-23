import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
const m=vi.hoisted(()=>({purge:vi.fn(async()=>[] as string[]),roomSettings:vi.fn(),readAp:vi.fn(),clients:vi.fn(),devices:vi.fn(),login:vi.fn(),siteRequest:vi.fn(),unauthorize:vi.fn(),kick:vi.fn(),db:{} as any,redis:{get:vi.fn(),set:vi.fn(),publish:vi.fn()}}));
vi.mock('../src/lib/prisma',()=>({prisma:new Proxy({},{get:(_,key)=>m.db[key]})}));
vi.mock('../src/lib/redis',()=>({redis:m.redis}));
vi.mock('../src/lib/network/unifi-guest-cache',()=>({clearUniFiGuestCache:m.purge}));
vi.mock('../src/lib/network/connections',()=>({resolveConnection:async()=>({id:'conn'})}));
vi.mock('../src/lib/settings',()=>({getUnifiConfig:async()=>({controllerUrl:'https://controller.test',username:'test',password:'test',site:'default'})}));
vi.mock('../src/lib/unifi',()=>({UnifiClient:class{login=m.login;getClients=m.clients;getDevices=m.devices;siteRequest=m.siteRequest;unauthorizeGuest=m.unauthorize;kickClient=m.kick;}}));
vi.mock('../src/lib/network/campaign-hotspot',()=>({
 hotspotClient:()=>({siteRequest:m.roomSettings}),
 controllerRows:(response:any)=>response.data,
}));
vi.mock('../src/lib/network/ap-ssh',()=>({readManagedApAttendanceStations:m.readAp}));
import {runAttendanceMonitorTick} from '../src/lib/attendance/monitor';
import {attendanceDurations,observedClients} from '../src/lib/attendance/observations';
const now=new Date('2026-10-28T17:30:00Z');
let session:any;
beforeEach(()=>{
 vi.clearAllMocks();vi.useFakeTimers();vi.setSystemTime(now);
 const reg={id:'r',primaryMac:'aa:bb:cc:dd:ee:ff',displayName:'Đại biểu',identityValue:'01',status:'PRESENT',currentApMac:'ap-room',lastSeenAt:new Date(now.getTime()-3000),firstSeenAt:new Date(now.getTime()-60000),updatedAt:new Date(now.getTime()-3000),absentStartedAt:null,consecutiveMissCount:0,totalPresentSeconds:57,totalAbsentSeconds:0,totalUnknownSeconds:0,warningCount:0,currentRssi:-55,intervals:[{id:'i',status:'PRESENT',joinedAt:new Date(now.getTime()-60000),leftAt:null,durationSeconds:null}]};
 session={id:'meeting',status:'ACTIVE',ssid:'Meeting',unifiSite:'default',targetApMacs:['ap-room'],warningThresholdMinutes:5,startTime:new Date(now.getTime()-120000),endTime:new Date(now.getTime()+60000),registrations:[reg]};
 m.db={
  attendanceSession:{findMany:vi.fn(async()=>[session]),findUnique:vi.fn(async()=>session),update:vi.fn(async({data}:any)=>Object.assign(session,data))},
  attendanceInterval:{update:vi.fn(async({where,data}:any)=>Object.assign(reg.intervals.find((i:any)=>i.id===where.id)!,data)),create:vi.fn(async({data}:any)=>{const interval={id:'i'+reg.intervals.length,leftAt:null,...data};reg.intervals.push(interval);return interval;})},
  attendanceRegistration:{update:vi.fn(async({data}:any)=>Object.assign(reg,data)),findFirst:vi.fn(async()=>null)},
  attendanceLog:{create:vi.fn(async({data}:any)=>data)},attendanceUnregisteredClient:{upsert:vi.fn(),deleteMany:vi.fn()},
  systemSetting:{findUnique:vi.fn(async()=>null)},$executeRaw:vi.fn(async()=>1),
 };
 m.db.$transaction=async(fn:any)=>fn(m.db);
 m.clients.mockResolvedValue([]);m.devices.mockResolvedValue([{mac:'ap-room',type:'uap',state:1,name:'Hội trường'}]);m.login.mockResolvedValue(true);m.siteRequest.mockResolvedValue({data:[]});m.unauthorize.mockResolvedValue(true);m.kick.mockResolvedValue(true);m.redis.set.mockResolvedValue('OK');
});
afterEach(()=>vi.useRealTimers());
describe('controller-driven attendance monitor',()=>{
 it('persists immediate departure and closes the presence interval at observation time',async()=>{
  await runAttendanceMonitorTick();
  expect(session.registrations[0].status).toBe('TEMPORARY_ABSENT');
  expect(session.registrations[0].totalPresentSeconds).toBe(60);
  expect(session.registrations[0].intervals[0].leftAt).toEqual(now);
  expect(m.redis.publish).toHaveBeenCalled();
 });
 it('records unknown time during a Controller outage without counting absence',async()=>{
  m.clients.mockRejectedValueOnce(new Error('offline'));await runAttendanceMonitorTick();
  expect(session.registrations[0].status).toBe('UNKNOWN');
  vi.setSystemTime(new Date(now.getTime()+10000));m.clients.mockRejectedValueOnce(new Error('offline'));await runAttendanceMonitorTick();
  expect(session.registrations[0].totalUnknownSeconds).toBe(10);expect(session.registrations[0].totalAbsentSeconds).toBe(0);
 });
 it('treats an empty AP snapshot as unknown, not an empty room',async()=>{
  m.devices.mockResolvedValue([]);await runAttendanceMonitorTick();expect(session.registrations[0].status).toBe('UNKNOWN');
 });
 it('shares a single in-flight Controller request for simultaneous viewers/manual ticks',async()=>{
  await Promise.all([runAttendanceMonitorTick(),runAttendanceMonitorTick(),runAttendanceMonitorTick()]);expect(m.clients).toHaveBeenCalledTimes(1);expect(m.db.attendanceRegistration.update).toHaveBeenCalledTimes(1);
 });
 it('rechecks session state under the lock so an END cannot be overwritten by a scan',async()=>{
  m.db.attendanceSession.findUnique.mockResolvedValue({...session,status:'ENDED'});await runAttendanceMonitorTick();expect(m.db.attendanceRegistration.update).not.toHaveBeenCalled();
 });
 it('ends a meeting at the configured deadline rather than accumulating time afterward',async()=>{
  session.endTime=new Date(now.getTime()-5000);await runAttendanceMonitorTick();expect(session.status).toBe('ENDED');expect(session.endedAt).toEqual(new Date(now.getTime()-5000));expect(session.registrations[0].totalPresentSeconds).toBe(55);
 });
  it('revokes and kicks only an unregistered authorized guest on the exact managed meeting WLAN',async()=>{
   const mac='22:33:44:55:66:77';
   session.ssid='WIFI PHÒNG HỌP';session.wlanConfId='room-wlan';
   session.targetApMacs=['ap-room'];
   m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key==='attendance:meeting:meeting'?{value:{version:1,attendanceEnabled:true,manageRoomWifi:true}}:null);
   m.clients.mockResolvedValue([{mac,ssid:session.ssid,essid:session.ssid,apMac:'ap-room',ap_mac:'ap-room',wlanconf_id:'room-wlan',authorized:true,isWired:false,connected:true}]);
   m.siteRequest.mockResolvedValue({data:[{mac,expired:false}]});

   await runAttendanceMonitorTick();

   expect(m.unauthorize).toHaveBeenCalledWith(mac);
   expect(m.kick).toHaveBeenCalledWith(mac);
   // F-81f646ccdb: the room AP's guest_authorized_mac entry is purged after the native revoke.
   expect(m.purge).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({mac,connectionId:'conn'}),[expect.any(String)]);
   expect(m.purge.mock.invocationCallOrder[0]).toBeGreaterThan(m.unauthorize.mock.invocationCallOrder[0]);
  });
  it('F-eccc100ac0: enforces during early check-in and without a stored wlanConfId, without touching attendance state',async()=>{
   const mac='22:33:44:55:66:77';
   session.ssid='WIFI PHÒNG HỌP';session.wlanConfId=null;session.status='READY';session.startTime=new Date(now.getTime()+600000);
   session.targetApMacs=['ap-room'];
   m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key==='attendance:meeting:meeting'?{value:{version:1,attendanceEnabled:true,manageRoomWifi:true}}:null);
   m.clients.mockResolvedValue([{mac,ssid:session.ssid,essid:session.ssid,apMac:'ap-room',ap_mac:'ap-room',wlanconf_id:'room-wlan',authorized:true,isWired:false,connected:true}]);
   m.siteRequest.mockImplementation(async(path:string)=>({data:path==='rest/wlanconf'?[{_id:'room-wlan',name:'WIFI PHÒNG HỌP'},{_id:'daily',name:'NXBST-2026'}]:[{mac,expired:false}]}));

   await runAttendanceMonitorTick();

   expect(m.unauthorize).toHaveBeenCalledWith(mac);
   expect(m.kick).toHaveBeenCalledWith(mac);
   expect(session.status).toBe('READY');
   expect(m.db.attendanceRegistration.update).not.toHaveBeenCalled();
  });
});
describe('room attendance at the scheduled start', () => {
 const start = new Date('2026-12-02T14:00:00+07:00');
 const mac = 'aa:bb:cc:dd:ee:ff';
 const ap = 'a4:f8:ff:32:b4:b7';
 const ssid = 'WIFI PHÒNG HỌP';
 const seconds = start.getTime()/1000;
 const station = {mac, ap_mac:ap, essid:ssid, last_seen:seconds};
 const device = (count:number) => ({mac:ap, name:'T11-2', state:1, last_seen:seconds,
   vap_table:[{essid:ssid, up:true, state:'RUN', num_sta:count}]});
 beforeEach(() => {
   vi.setSystemTime(start);
   Object.assign(session,{status:'READY',startTime:start,endTime:new Date(+start+3600000),ssid,targetApMacs:[ap]});
   Object.assign(session.registrations[0],{status:'PRESENT',createdAt:new Date(+start-600000),
     updatedAt:new Date(+start-600000),firstSeenAt:start,lastSeenAt:start,currentApMac:null,
     intervals:[{id:'i',status:'PRESENT',joinedAt:start,leftAt:null}]});
   m.devices.mockResolvedValue([device(1)]);
   m.clients.mockResolvedValue([station]);
   m.roomSettings.mockResolvedValue({data:[{key:'mgmt'}]});
   m.readAp.mockRejectedValue(new Error('AP read timeout'));
 });
 it('classifies all 114 early registrations on the first tick, recording the AP for the 80 associated devices',async()=>{
   const regs=Array.from({length:114},(_,i)=>({...session.registrations[0],id:String(i),
     primaryMac:'aa:bb:cc:dd:ee:'+i.toString(16).padStart(2,'0'),
     intervals:[{id:'early'+i,status:'PRESENT',joinedAt:start,leftAt:null}]}));
   session.registrations=regs;
   m.db.attendanceRegistration.update.mockImplementation(async({where,data}:any)=>Object.assign(regs[Number(where.id)],data));
   m.db.attendanceInterval.update.mockImplementation(async({where,data}:any)=>({id:where.id,...data}));
   m.db.attendanceInterval.create.mockImplementation(async({data}:any)=>({id:'next'+data.registrationId,...data}));
   m.clients.mockResolvedValue(regs.slice(0,80).map(r=>({...station,mac:r.primaryMac})));
   m.devices.mockResolvedValue([device(80)]);
   vi.setSystemTime(new Date(+start-1000));
   await runAttendanceMonitorTick();
   expect(m.clients).not.toHaveBeenCalled();
   vi.setSystemTime(start);
   await runAttendanceMonitorTick();
   expect(session.status).toBe('ACTIVE');
   expect(regs.filter(r=>r.status==='PRESENT' && r.currentApMac===ap)).toHaveLength(80);
   expect(regs.filter(r=>r.status==='TEMPORARY_ABSENT' && +r.absentStartedAt===+start)).toHaveLength(34);
   expect(m.clients).toHaveBeenCalledTimes(1);
   expect(m.readAp).toHaveBeenCalledTimes(1);
   expect(m.unauthorize).not.toHaveBeenCalled();
   expect(m.kick).not.toHaveBeenCalled();
 });
 it('still identifies a fresh client when management settings are unavailable and room totals are incomplete',async()=>{
   m.roomSettings.mockRejectedValueOnce(new Error('unavailable'));
   m.devices.mockResolvedValue([device(2)]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'PRESENT',currentApMac:ap});
   expect(m.readAp).not.toHaveBeenCalled();
 });
 it.each([
   ['stale AP with recent client',[station],{...device(1),last_seen:seconds-70}],
   ['stale client',[{...station,last_seen:seconds-70}],device(1)],
   ['missing client',[],device(1)],
   ['stale AP with empty station list',[],{...device(0),last_seen:seconds-70}],
   ['offline AP',[station],{...device(1),state:0}],
   ['different WLAN',[{...station,essid:'Lobby'}],device(1)],
 ] as const)('keeps incomplete evidence unknown (%s)',async(_label,clients,apInfo)=>{
   m.devices.mockResolvedValue([apInfo]);
   m.clients.mockResolvedValue(clients);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'UNKNOWN',currentApMac:null});
 });
 it('accepts millisecond and string timestamps without replacing the report time with the poll time',async()=>{
   vi.setSystemTime(new Date(+start+12000));
   m.devices.mockResolvedValue([{...device(1),last_seen:String(+start)}]);
   m.clients.mockResolvedValue([{...station,last_seen:String(seconds+5)}]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'PRESENT',currentApMac:ap,lastSeenAt:new Date(+start+5000)});
 });
 it('prefers a successful empty radio read when the Controller still lists the device',async()=>{
   m.readAp.mockResolvedValueOnce([]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0].status).toBe('TEMPORARY_ABSENT');
 });
 it('starts the absence clock at 14:00, warns after the configured 15 minutes and recovers on return',async()=>{
   session.warningThresholdMinutes=15;
   m.clients.mockResolvedValue([]);
   m.devices.mockResolvedValue([device(0)]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'TEMPORARY_ABSENT',absentStartedAt:start});
   vi.setSystemTime(new Date(+start+15*60000));
   m.devices.mockResolvedValue([{...device(0),last_seen:seconds+900}]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'ALERT_ABSENT',warningCount:1});
   vi.setSystemTime(new Date(+start+901000));
   m.devices.mockResolvedValue([{...device(1),last_seen:seconds+901}]);
   m.clients.mockResolvedValue([{...station,last_seen:seconds+901}]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'PRESENT',currentApMac:ap,absentStartedAt:null});
 });
 it('counts a manually confirmed attendee through an outage and a confirmed WiFi departure until meeting end',async()=>{
   const registration=session.registrations[0];
   m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>
     where.key==='attendance:manual-present:meeting' ? {value:{version:1,until:'SESSION_END',registrationIds:[registration.id]}} : null);
   m.devices.mockResolvedValue([]);
   await runAttendanceMonitorTick();
   expect(registration).toMatchObject({status:'PRESENT',currentApMac:null,totalPresentSeconds:0});
   vi.setSystemTime(new Date(+start+120000));
   m.devices.mockResolvedValue([device(0)]);
   m.clients.mockResolvedValue([]);
   m.readAp.mockResolvedValue([]);
   await runAttendanceMonitorTick();
   expect(registration).toMatchObject({status:'PRESENT',currentApMac:null,totalPresentSeconds:120});
   session.endTime=new Date(+start+180000);
   vi.setSystemTime(new Date(+start+190000));
   await runAttendanceMonitorTick();
   expect(session.status).toBe('ENDED');
   expect(registration.totalPresentSeconds).toBe(180);
   expect(registration.intervals[0].leftAt).toEqual(session.endTime);
 });
 it('applies automatic attendance to a person outside the confirmed roster',async()=>{
   m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>
     where.key==='attendance:manual-present:meeting' ? {value:{version:1,until:'SESSION_END',registrationIds:['other']}} : null);
   m.readAp.mockResolvedValue([]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0].status).toBe('TEMPORARY_ABSENT');
 });
 it('confirms an individual on a readable AP even if the other AP is offline',async()=>{
   session.targetApMacs.push('aa:bb:cc:00:00:99');
   m.readAp.mockResolvedValueOnce([station]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'PRESENT',currentApMac:ap});
 });
 it('shows the correct AP health message when client totals do not match',async()=>{
   m.devices.mockResolvedValue([device(2)]);
   m.clients.mockResolvedValue([]);
   await runAttendanceMonitorTick();
   const [,json]=m.redis.set.mock.calls.find(([key])=>key==='attendance:sync:meeting')!;
   expect(JSON.parse(json)).toMatchObject({healthy:false,message:expect.stringContaining('AP phòng họp đang trực tuyến')});
 });
 it('does not treat a report from before a confirmed departure as a return',async()=>{
   m.readAp.mockResolvedValueOnce([]);
   await runAttendanceMonitorTick();
   vi.setSystemTime(new Date(+start+5000));
   await runAttendanceMonitorTick();
   expect(session.registrations[0].status).toBe('TEMPORARY_ABSENT');
   m.clients.mockResolvedValue([{...station,last_seen:seconds+5}]);
   await runAttendanceMonitorTick();
   expect(session.registrations[0]).toMatchObject({status:'PRESENT',currentApMac:ap});
 });
});
describe('observation accounting',()=>{
 it('maps official uplink device IDs and excludes explicitly disconnected or wired clients',()=>{
  const result=observedClients([{macAddress:'AA-BB-CC-DD-EE-FF',uplinkDeviceId:'device',ssid:'Meeting'},{mac:'off',connected:false},{mac:'wire',isWired:true}],[{id:'device',mac:'AP-ROOM'}]);
  expect(result).toHaveLength(1);expect(result[0].apMac).toBe('ap:room');
 });
 it('keeps UNKNOWN intervals out of absent seconds',()=>{
  const start=new Date(now.getTime()-20000);
  expect(attendanceDurations([{status:'PRESENT',joinedAt:start,leftAt:new Date(now.getTime()-10000)},{status:'UNKNOWN',joinedAt:new Date(now.getTime()-10000)}],start,now)).toEqual({totalPresentSeconds:10,totalUnknownSeconds:10,totalAbsentSeconds:0});
 });
});
