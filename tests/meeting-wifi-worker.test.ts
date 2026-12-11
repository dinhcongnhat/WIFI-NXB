import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({
 db:{attendanceSession:{findMany:vi.fn(),updateMany:vi.fn()},systemSetting:{findMany:vi.fn(),findUnique:vi.fn(),upsert:vi.fn(),delete:vi.fn(),deleteMany:vi.fn()}},
 redis:{set:vi.fn(),eval:vi.fn()},resolve:vi.fn(),wlans:vi.fn(),devices:vi.fn(),adapter:vi.fn(),cleanup:vi.fn(),
}));
vi.mock('@/lib/prisma',()=>({prisma:mocks.db}));
vi.mock('@/lib/redis',()=>({redis:mocks.redis}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:mocks.resolve}));
vi.mock('@/lib/network/campaign-hotspot',()=>({configuredHotspotSites:()=>['default'],hotspotClient:()=>({siteRequest:mocks.devices}),hotspotPortalReady:vi.fn(async()=>true),readHotspotWlans:mocks.wlans,controllerRows:(v:any)=>v.data}));
vi.mock('@/lib/attendance/meeting-wifi-unifi',()=>({createUnifiMeetingWifiAdapter:mocks.adapter}));
vi.mock('@/lib/attendance/meeting-access-cleanup',()=>({runMeetingAccessCleanupTick:mocks.cleanup}));
vi.mock('@/lib/attendance/meeting-access-renewal',()=>({runMeetingAccessRenewalTick:vi.fn(async()=>({considered:0,renewed:0,failed:0}))}));
import {runMeetingWifiTick,MEETING_WIFI_STATUS_KEY} from '@/lib/attendance/meeting-wifi-worker';
const room=['a4:f8:ff:32:b4:b7','a4:f8:ff:32:c5:58'],hall=['a4:f8:ff:32:d0:b0','70:a7:41:eb:a1:49'];
const meeting={id:'meeting',status:'READY',ssid:'WIFI PHÒNG HỌP',unifiSite:'default',startTime:new Date(Date.now()-60000),endTime:new Date(Date.now()+60000),targetApMacs:room};
function lastStatus(){return JSON.parse(mocks.redis.set.mock.calls.filter(c=>c[0]===MEETING_WIFI_STATUS_KEY).at(-1)?.[1]||'{}');}
beforeEach(()=>{vi.clearAllMocks();mocks.cleanup.mockResolvedValue({pending:0,revoked:0,failed:0});process.env.APP_SERVER_MODE='backend';process.env.CAMPAIGN_HOTSPOT_ENABLED='true';mocks.redis.set.mockResolvedValue('OK');mocks.redis.eval.mockResolvedValue(1);mocks.db.attendanceSession.findMany.mockResolvedValue([meeting]);mocks.db.attendanceSession.updateMany.mockResolvedValue({count:1});mocks.db.systemSetting.findMany.mockResolvedValue([]);mocks.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>({value:where.key.startsWith('campaignHotspot:')?{version:1,connectionId:'connection',site:'default',wlans:[{wlanId:'meeting-wlan',originalGuest:false}]}:{version:1,attendanceEnabled:true,manageRoomWifi:true}}));mocks.resolve.mockResolvedValue({id:'connection'});mocks.wlans.mockResolvedValue([{_id:'meeting-wlan',name:'WIFI PHÒNG HỌP ',is_guest:true},{_id:'daily-wlan',name:'NXBST-2026'}]);mocks.devices.mockResolvedValue({data:[...room.map(mac=>({mac,state:1,last_seen:Date.now()/1000,vap_table:[{essid:'WIFI PHÒNG HỌP ',wlanconf_id:'meeting-wlan',is_guest:true,up:true,state:'RUN'}]})),...hall.map(mac=>({mac,state:1,last_seen:Date.now()/1000,vap_table:[]}))]});});
describe('independent meeting WiFi scheduler',()=>{
 it('blocks missing dailySSID without creating WLANs or reaching writeadapter',async()=>{mocks.wlans.mockResolvedValue([{_id:'meeting-wlan',name:'WIFI PHÒNG HỌP '}]);await runMeetingWifiTick();expect(lastStatus().status).toBe('needs-attention');expect(lastStatus().sites[0].message).toContain('NXBST-2026');expect(mocks.adapter).not.toHaveBeenCalled();});
 it('blocks either offline roomAP without changing WLANs',async()=>{mocks.devices.mockResolvedValue({data:room.map((mac,index)=>({mac,state:index===0?0:1}))});await runMeetingWifiTick();expect(lastStatus().sites[0].message).toContain('trực tuyến');expect(mocks.adapter).not.toHaveBeenCalled();});
 it('does not switch WiFi for a disabled attendance toggle',async()=>{mocks.db.systemSetting.findUnique.mockResolvedValue({value:{attendanceEnabled:false,manageRoomWifi:true}});await runMeetingWifiTick();expect(mocks.resolve).not.toHaveBeenCalled();expect(lastStatus().status).toBe('idle');expect(mocks.db.attendanceSession.updateMany).not.toHaveBeenCalled();});
 it('promotes an enabled READY meeting and snapshots before calling the controller without any frontend visit',async()=>{let current={meeting:false,daily:true};const write=vi.fn(async(v:any)=>{current=v;});mocks.adapter.mockReturnValue({validate:vi.fn(),read:vi.fn(async()=>current),desired:(before:any)=>({...before,meeting:true,daily:false}),write});await runMeetingWifiTick();expect(mocks.db.attendanceSession.updateMany).not.toHaveBeenCalled();expect(mocks.db.systemSetting.upsert.mock.invocationCallOrder[0]).toBeLessThan(write.mock.invocationCallOrder[0]);expect(lastStatus().status).toBe('active');});
 it('reports applying when controller config is accepted but fresh AP telemetry still broadcasts the old dailySSID',async()=>{
  let current={meeting:false,daily:true};mocks.adapter.mockReturnValue({validate:vi.fn(),read:vi.fn(async()=>current),desired:()=>({meeting:true,daily:false}),write:vi.fn(async value=>{current=value;})});
  mocks.devices.mockResolvedValue({data:room.map(mac=>({mac,state:1,last_seen:Date.now()/1000,vap_table:[{essid:'NXBST-2026',wlanconf_id:'daily-wlan',up:true,state:'RUN'}]}))});
  await runMeetingWifiTick();expect(mocks.devices).toHaveBeenCalledTimes(2);expect(lastStatus().status).toBe('applying');expect(lastStatus().sites[0]).toMatchObject({status:'applying',message:expect.stringContaining('chờ AP nhận')});
 });
 it.each(['missing-operational-flags','daily-still-on'])('keeps status applying for unverified radio state: %s',async reason=>{
  let current={meeting:false,daily:true};mocks.adapter.mockReturnValue({validate:vi.fn(),read:vi.fn(async()=>current),desired:()=>({meeting:true,daily:false}),write:vi.fn(async value=>{current=value;})});
  const vap=reason==='missing-operational-flags'?{essid:'WIFI PHÒNG HỌP',wlanconf_id:'meeting-wlan',is_guest:true}:{essid:'WIFI PHÒNG HỌP',wlanconf_id:'meeting-wlan',is_guest:true,up:true,state:'RUN'};
  mocks.devices.mockResolvedValue({data:room.map(mac=>({mac,state:1,last_seen:Date.now()/1000,vap_table:[vap,...(reason==='daily-still-on'?[{essid:'NXBST-2026',wlanconf_id:'daily-wlan',up:true,state:'RUN'}]:[])]}))});
  await runMeetingWifiTick();expect(lastStatus().status).toBe('applying');
 });
 it('waits for the owned custom portal before enabling broadcast',async()=>{mocks.wlans.mockResolvedValue([{_id:'meeting-wlan',name:'WIFI PHÒNG HỌP ',is_guest:false},{_id:'daily-wlan',name:'NXBST-2026'}]);await runMeetingWifiTick();expect(lastStatus().sites[0].message).toContain('cổng WiFi');expect(mocks.db.systemSetting.upsert).not.toHaveBeenCalled();expect(mocks.devices.mock.calls.every(call=>call[1]!=='PUT')).toBe(true);});
 it('F-6aa634d269: queues an ended meeting for access cleanup while the next back-to-back meeting keeps the room WiFi',async()=>{
  const applied={meeting:true,daily:false};
  mocks.adapter.mockReturnValue({validate:vi.fn(),read:vi.fn(async()=>applied),desired:()=>applied,write:vi.fn()});
  const ownership={version:1,owners:['ended-a'],consentOwners:['ended-a'],phase:'active',preparedAt:Date.now(),before:{meeting:false,daily:true},applied};
  mocks.db.systemSetting.findMany.mockImplementation(async({where}:any)=>where.key.startsWith==='attendance:meeting-wifi:owned:'?[{key:'attendance:meeting-wifi:owned:connection:default',value:ownership}]:[]);
  mocks.db.systemSetting.deleteMany=vi.fn(async()=>({count:1}));
  await runMeetingWifiTick();
  const cleanupWrite=mocks.db.systemSetting.upsert.mock.calls.find(([args]:any)=>String(args.where.key).includes('cleanup'));
  expect(cleanupWrite?.[0].create.value).toEqual({version:1,meetingIds:['ended-a']});
  expect(mocks.cleanup).toHaveBeenCalledWith(expect.objectContaining({endedMeetingIds:['ended-a']}));
  const saved=mocks.db.systemSetting.upsert.mock.calls.map(([args]:any)=>args).find((args:any)=>args.where.key==='attendance:meeting-wifi:owned:connection:default');
  expect(saved.create.value.consentOwners).toEqual(['meeting']);
 });
 it('does no controller reads or writes on frontend processes',async()=>{process.env.APP_SERVER_MODE='frontend';await runMeetingWifiTick();expect(mocks.resolve).not.toHaveBeenCalled();expect(mocks.db.attendanceSession.findMany).not.toHaveBeenCalled();});
});

it('resumes durable consent cleanup even if the meeting WLAN has been removed',async()=>{mocks.db.attendanceSession.findMany.mockResolvedValue([]);mocks.db.systemSetting.findMany.mockImplementation(async({where}:any)=>where.key.startsWith.startsWith('attendance:meeting-wifi:cleanup:')?[{key:'attendance:meeting-wifi:cleanup:connection:default',value:{version:1,meetingIds:['ended-meeting']}}]:[]);mocks.db.systemSetting.deleteMany=vi.fn(async()=>({count:1}));await runMeetingWifiTick();expect(mocks.cleanup).toHaveBeenCalledWith(expect.objectContaining({endedMeetingIds:['ended-meeting']}));expect(mocks.wlans).not.toHaveBeenCalled();});
