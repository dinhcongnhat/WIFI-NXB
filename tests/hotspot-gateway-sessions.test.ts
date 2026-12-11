import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>{
 const settings=new Map<string,unknown>();
 const db={
  systemSetting:{
   findMany:vi.fn(async({where}:any)=>[...settings].filter(([k])=>k.startsWith(where.key.startsWith)).map(([key,value])=>({key,value}))),
   findUnique:vi.fn(async({where}:any)=>settings.has(where.key)?{key:where.key,value:settings.get(where.key)}:null),
   upsert:vi.fn(async({where,create}:any)=>{settings.set(where.key,create.value);return {};}),
   deleteMany:vi.fn(async()=>({count:0})),
  },
  campaign:{findUnique:vi.fn()},
  attendanceSession:{findUnique:vi.fn(),findMany:vi.fn(async()=>[] as {ssid:string}[])},
  attendanceRegistration:{findFirst:vi.fn()},
 };
 const store=new Map<string,string>();
 const redis={set:vi.fn(async(k:string,v:string,...args:unknown[])=>{if(args.includes('NX')&&store.has(k))return null;store.set(k,v);return 'OK';}),eval:vi.fn(async(_s:string,_n:number,k:string)=>{store.delete(k);return 1;})};
 return {settings,db,redis,store,exemptions:[] as {mac:string;enabled:boolean}[],guest:vi.fn(async()=>false),meetingSettings:{version:1,attendanceEnabled:true,manageRoomWifi:true}};
});
vi.mock('@/lib/prisma',()=>({prisma:mocks.db}));
vi.mock('@/lib/redis',()=>({redis:mocks.redis}));
vi.mock('@/lib/network/unifi-exempt-store',()=>({listDeviceExemptions:async()=>mocks.exemptions}));
vi.mock('@/lib/attendance/meeting-guests',()=>({hasMeetingGuestAdmission:mocks.guest}));
vi.mock('@/lib/attendance/meeting-settings',()=>({readMeetingSettings:async()=>mocks.meetingSettings}));

import {setHotspotRouterForTests} from '@/lib/network/hotspot-gateway';
import {GATEWAY_SESSION_PREFIX,grantGatewaySession,listGatewaySessions,resetGatewayCampaign,resumeGatewaySession,runGatewaySessionTick,selectGatewayKickTargets,setGatewayKickerForTests} from '@/lib/network/hotspot-gateway-sessions';

const network={cidr:'192.168.16.0/21',server:'hs-guest',ssid:'NXBST-2026'};
function fakeRouter(){
 const t:Record<string,Record<string,string>[]>={'/ip/hotspot/host':[{address:'192.168.16.20','mac-address':'AA:BB:CC:00:11:22',server:'hs-guest'},{address:'192.168.16.21','mac-address':'AA:BB:CC:00:11:33',server:'hs-guest'}],'/ip/hotspot/active':[],'/ip/hotspot/user':[],'/ip/hotspot/cookie':[],'/ip/hotspot/ip-binding':[]};
 let id=0;
 setHotspotRouterForTests(async()=>({async rawRequest(path:string,method:string,body?:any){
  const [base,q]=path.split('?');
  if(method==='GET'){const f=Object.fromEntries(new URLSearchParams(q??''));return t[base].filter(r=>Object.entries(f).every(([k,v])=>r[k]===v));}
  if(method==='PUT'){t[base].push({...body,'.id':`*${++id}`});return {};}
  if(method==='DELETE'){const table=base.slice(0,base.lastIndexOf('/')),rid=decodeURIComponent(base.slice(base.lastIndexOf('/')+1));t[table]=t[table].filter(r=>r['.id']!==rid);return {};}
  if(base==='/ip/hotspot/active/login'){const host=t['/ip/hotspot/host'].find(h=>h.address===body.ip)!;t['/ip/hotspot/active'].push({'.id':`*${++id}`,user:body.user,address:body.ip,'mac-address':body['mac-address'],server:host.server,uptime:'5s'});return {};}
  throw Error('unexpected '+path);
 }}));
 return t;
}
let kicked:string[]=[];
beforeEach(()=>{
 vi.stubEnv('HOTSPOT_GATEWAY_NETWORKS','192.168.16.0/21=hs-guest=NXBST-2026');
 mocks.settings.clear();mocks.store.clear();mocks.exemptions.length=0;kicked=[];
 setGatewayKickerForTests(async macs=>{kicked.push(...macs);});
 mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(Date.now()+86400000)});
 mocks.db.attendanceSession.findMany.mockResolvedValue([]);
 mocks.meetingSettings={version:1,attendanceEnabled:true,manageRoomWifi:true};
});
afterEach(()=>{vi.unstubAllEnvs();setHotspotRouterForTests();setGatewayKickerForTests();});

describe('gateway session ledger',()=>{
 it('writes the ledger before the router login and keeps it active',async()=>{
  const t=fakeRouter();
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  expect(t['/ip/hotspot/active']).toHaveLength(1);
  const [s]=await listGatewaySessions({state:'active'});
  expect(s).toMatchObject({campaignId:'c1',server:'hs-guest',mac:'aa:bb:cc:00:11:22'});
  expect(s.expiresAt-s.authorizedAt).toBe(30*60000);
 });
 it('marks the ledger revoked when the router refuses the login',async()=>{
  fakeRouter();
  await expect(grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:99',ip:'192.168.16.99',minutes:30})).rejects.toBeTruthy();
  expect(await listGatewaySessions({state:'active'})).toHaveLength(0);
 });
 it('expires on wall-clock time (work Reset boundary) and kicks the device',async()=>{
  const t=fakeRouter();
  mocks.settings.set('campaignHotspot:sessionPolicy:c1',{version:1,sessionMinutes:30,workSessionEnabled:false});
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  await runGatewaySessionTick(Date.now()+10*60000);
  expect(t['/ip/hotspot/active']).toHaveLength(1);
  await runGatewaySessionTick(Date.now()+31*60000);
  expect(t['/ip/hotspot/active']).toHaveLength(0);
  expect(t['/ip/hotspot/user']).toHaveLength(0);
  expect(kicked).toEqual(['aa:bb:cc:00:11:22']);
  expect((await listGatewaySessions())[0]).toMatchObject({state:'revoked',revokeReason:'expired'});
 });
 it('sweeps router logins without a live ledger row only after the grace period',async()=>{
  const t=fakeRouter();
  t['/ip/hotspot/active'].push({'.id':'*a',address:'192.168.16.21','mac-address':'AA:BB:CC:00:11:33',server:'hs-guest',uptime:'20s'});
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/active']).toHaveLength(1);
  t['/ip/hotspot/active'][0].uptime='3m2s';
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/active']).toHaveLength(0);
 });
 it('mirrors exempt devices as hotspot bypass bindings and removes stale ones',async()=>{
  const t=fakeRouter();
  mocks.exemptions.push({mac:'aa:bb:cc:00:44:55',enabled:true},{mac:'aa:bb:cc:00:66:77',enabled:false});
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/ip-binding']).toEqual([expect.objectContaining({'mac-address':'AA:BB:CC:00:44:55',server:'hs-guest',type:'bypassed',comment:'WMK exempt'})]);
  mocks.exemptions.length=0;
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/ip-binding']).toHaveLength(0);
 });
 it('Reset WiFi rotates the campaign epoch, revokes ledger and pre-ledger logins, and kicks',async()=>{
  const t=fakeRouter();
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  t['/ip/hotspot/active'].push({'.id':'*old',address:'192.168.16.21','mac-address':'AA:BB:CC:00:11:33',server:'hs-guest',uptime:'2h'});
  const result=await resetGatewayCampaign('c1',{forceReauth:true});
  expect(result).toMatchObject({revoked:2,failed:0});
  expect(t['/ip/hotspot/active']).toHaveLength(0);
  expect(mocks.settings.get('campaignHotspot:reset:c1')).toMatchObject({version:1});
  expect(kicked.sort()).toEqual(['aa:bb:cc:00:11:22','aa:bb:cc:00:11:33']);
 });
 it('revokes meeting grants once the meeting ends or the registration is gone',async()=>{
  const t=fakeRouter();
  await grantGatewaySession({campaignId:'meeting_m1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:60});
  mocks.db.attendanceSession.findUnique.mockResolvedValue({status:'ACTIVE',endTime:new Date(Date.now()+3600000)});
  mocks.db.attendanceRegistration.findFirst.mockResolvedValue({id:'r1'});
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/active']).toHaveLength(1);
  mocks.db.attendanceRegistration.findFirst.mockResolvedValue(null);
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/active']).toHaveLength(0);
  expect((await listGatewaySessions())[0].revokeReason).toBe('meeting-unregistered');
 });
 it('does nothing without configured gateway networks',async()=>{
  vi.stubEnv('HOTSPOT_GATEWAY_NETWORKS','');
  await expect(runGatewaySessionTick()).resolves.toEqual({expired:0,orphans:0,bindings:0});
  expect([...mocks.settings.keys()].some(k=>k.startsWith(GATEWAY_SESSION_PREFIX))).toBe(false);
 });
});

describe('roaming and staff SSID safety',()=>{
 it('resumes a still-valid session after the router lost it (roam / IP change / reboot) without a new consent',async()=>{
  const t=fakeRouter();
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(Date.now()+86400000)});
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:120});
  // The device comes back with a new IP (same MAC) and the router no longer has its login.
  t['/ip/hotspot/active'].length=0;t['/ip/hotspot/host'][0].address='192.168.16.30';
  await expect(resumeGatewaySession('192.168.16.30',network)).resolves.toBe(true);
  expect(t['/ip/hotspot/active']).toEqual([expect.objectContaining({address:'192.168.16.30','mac-address':'AA:BB:CC:00:11:22'})]);
  const user=t['/ip/hotspot/user'][0];expect(Number(user['limit-uptime'].replace('m',''))).toBeLessThanOrEqual(120);
  expect((await listGatewaySessions({state:'active'}))[0].ip).toBe('192.168.16.30');
 });
 it('never resumes a revoked, expired or ended-campaign session',async()=>{
  const t=fakeRouter();
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(Date.now()+86400000)});
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  await resetGatewayCampaign('c1',{forceReauth:true});
  await expect(resumeGatewaySession('192.168.16.20',network)).resolves.toBe(false);
  expect(t['/ip/hotspot/active']).toHaveLength(0);
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  t['/ip/hotspot/active'].length=0;
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:false,endTime:new Date(Date.now()+86400000)});
  await expect(resumeGatewaySession('192.168.16.20',network)).resolves.toBe(false);
  await expect(resumeGatewaySession('192.168.16.20',network,Date.now()+31*60000)).resolves.toBe(false);
 });
 it('kicks only stations on a gateway SSID, never WFH or Management-Wifi',()=>{
  const stations=[
   {mac:'AA:BB:CC:00:11:22',essid:'NXBST-2026',is_wired:false},
   {mac:'aa:bb:cc:00:11:33',essid:'WFH',is_wired:false},
   {mac:'aa:bb:cc:00:11:44',essid:'Management-Wifi',is_wired:false},
   {mac:'aa:bb:cc:00:11:55',essid:'NXBST-2026',is_wired:false},
  ];
  expect(selectGatewayKickTargets(stations,['aa:bb:cc:00:11:22','aa:bb:cc:00:11:33','aa:bb:cc:00:11:44'])).toEqual(['aa:bb:cc:00:11:22']);
 });
});

describe('policy deadline reconciliation',()=>{
 it('extends a session that was cut short by the old 240-minute cap, with a router re-login',async()=>{
  const t=fakeRouter();
  const end=Date.now()+86400000;
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(end)});
  mocks.settings.set('campaignHotspot:sessionPolicy:c1',{version:1,sessionMinutes:240,workSessionEnabled:false});
  // Granted with 30 minutes, policy now says 240 from authorization.
  const s=await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  await runGatewaySessionTick();
  const [after]=await listGatewaySessions({state:'active'});
  expect(after.expiresAt).toBe(s.authorizedAt+240*60000);
  expect(Number(t['/ip/hotspot/user'][0]['limit-uptime'].replace('m',''))).toBeGreaterThan(200);
  expect(t['/ip/hotspot/active']).toHaveLength(1);
 });
 it('never shortens an existing session',async()=>{
  fakeRouter();
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(Date.now()+86400000)});
  mocks.settings.set('campaignHotspot:sessionPolicy:c1',{version:1,sessionMinutes:10,workSessionEnabled:false});
  const s=await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:60});
  await runGatewaySessionTick();
  expect((await listGatewaySessions({state:'active'}))[0].expiresAt).toBe(s.expiresAt);
 });
});

describe('switching a campaign to once-a-day Reset',()=>{
 it('extends running sessions from the 13:30 cut to 00:59 without a new login prompt',async()=>{
  const t=fakeRouter();
  const end=Date.now()+30*86400000;
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(end)});
  mocks.settings.set('campaignHotspot:sessionPolicy:c1',{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:0,workResetMode:'nightly'});
  const s=await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:5,expiresAt:Date.now()+5*60000});
  await runGatewaySessionTick();
  const [after]=await listGatewaySessions({state:'active'});
  expect(after.expiresAt).toBeGreaterThan(s.expiresAt);
  // Next 00:59 Vietnam (17:59 UTC).
  expect(new Date(after.expiresAt).getUTCHours()*60+new Date(after.expiresAt).getUTCMinutes()).toBe(17*60+59);
  expect(t['/ip/hotspot/active']).toHaveLength(1);
 });
});

describe('audit 2026-12-11 revocation hardening',()=>{
 it('F-33e5914469: a session granted before Reset WiFi is revoked by the tick and never resumed, even if the reset missed it',async()=>{
  const t=fakeRouter();
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  // Reset recorded but the router revoke never happened (transient failure / racing grant).
  mocks.settings.set('campaignHotspot:reset:c1',{version:1,epoch:'e2',resetAt:Date.now()+1});
  t['/ip/hotspot/active'].length=0;
  await expect(resumeGatewaySession('192.168.16.20',network)).resolves.toBe(false);
  await grantGatewaySession({campaignId:'c2',network,mac:'aa:bb:cc:00:11:33',ip:'192.168.16.21',minutes:30}).catch(()=>{});
  mocks.settings.set('campaignHotspot:reset:c1',{version:1,epoch:'e2',resetAt:Date.now()+1});
  await runGatewaySessionTick(Date.now()+2);
  expect((await listGatewaySessions()).find(s=>s.campaignId==='c1')).toMatchObject({state:'revoked',revokeReason:'admin-reset'});
 });
 it('F-33e5914469: Reset WiFi marks the ledger revoked even when the router call fails',async()=>{
  const t=fakeRouter();
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  setHotspotRouterForTests(async()=>({async rawRequest(path:string){if(path.startsWith('/ip/hotspot/active?'))return t['/ip/hotspot/active'];throw Error('router timeout');}}));
  const result=await resetGatewayCampaign('c1',{forceReauth:true});
  expect(result.failed).toBe(1);
  expect((await listGatewaySessions())[0]).toMatchObject({state:'revoked',revokeReason:'admin-reset'});
 });
 it('F-898e0141fa: deactivated, deleted, moved or shortened campaigns end their gateway sessions and are never extended',async()=>{
  const t=fakeRouter();
  mocks.settings.set('campaignHotspot:sessionPolicy:c1',{version:1,sessionMinutes:240,workSessionEnabled:false});
  await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:false,endTime:new Date(Date.now()+86400000)});
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/active']).toHaveLength(0);
  expect((await listGatewaySessions())[0]).toMatchObject({state:'revoked',revokeReason:'campaign-inactive'});
  for(const [campaign,reason] of [[null,'campaign-deleted'],[{id:'c1',ssid:'OTHER',active:true,endTime:new Date(Date.now()+86400000)},'campaign-ssid-changed']] as const){
   mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(Date.now()+86400000)});
   await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:30});
   mocks.db.campaign.findUnique.mockResolvedValue(campaign);
   await runGatewaySessionTick();
   expect((await listGatewaySessions())[0]).toMatchObject({state:'revoked',revokeReason:reason});
  }
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(Date.now()+86400000)});
  const s=await grantGatewaySession({campaignId:'c1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:120});
  const end=Date.now()+10*60000;
  mocks.db.campaign.findUnique.mockResolvedValue({id:'c1',ssid:'NXBST-2026',active:true,endTime:new Date(end)});
  await runGatewaySessionTick();
  expect((await listGatewaySessions({state:'active'}))[0].expiresAt).toBe(end);
  expect(end).toBeLessThan(s.expiresAt);
 });
 it('F-37bb504951: a meeting session resumes only while the device is still registered or admitted',async()=>{
  const t=fakeRouter();
  mocks.db.attendanceSession.findUnique.mockResolvedValue({status:'ACTIVE',endTime:new Date(Date.now()+3600000)});
  await grantGatewaySession({campaignId:'meeting_m1',network,mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',minutes:60});
  t['/ip/hotspot/active'].length=0;
  mocks.db.attendanceRegistration.findFirst.mockResolvedValue(null);mocks.guest.mockResolvedValue(false);
  await expect(resumeGatewaySession('192.168.16.20',network)).resolves.toBe(false);
  mocks.db.attendanceRegistration.findFirst.mockResolvedValue({id:'r1'});mocks.meetingSettings={version:1,attendanceEnabled:false,manageRoomWifi:true};
  await expect(resumeGatewaySession('192.168.16.20',network)).resolves.toBe(false);
  mocks.meetingSettings={version:1,attendanceEnabled:true,manageRoomWifi:true};
  await expect(resumeGatewaySession('192.168.16.20',network)).resolves.toBe(true);
 });
 it('F-f83ad40964: exempt devices get no bypass on a room with an active meeting, and regain it after',async()=>{
  const t=fakeRouter();
  mocks.exemptions.push({mac:'aa:bb:cc:00:44:55',enabled:true});
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/ip-binding']).toHaveLength(1);
  mocks.db.attendanceSession.findMany.mockResolvedValue([{ssid:'NXBST-2026'}]);
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/ip-binding']).toHaveLength(0);
  mocks.db.attendanceSession.findMany.mockResolvedValue([]);
  await runGatewaySessionTick();
  expect(t['/ip/hotspot/ip-binding']).toHaveLength(1);
 });
});
