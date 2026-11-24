import {afterEach,describe,expect,it,vi} from 'vitest';
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:async()=>null}}}));
import {gatewayGrantWindow,gatewaySessionDeadline,gatewayForIp,gatewayNetworks,isGatewaySsid,loginHotspotGuest,readHotspotSession,resolveHotspotHost,revokeHotspotGuest,setHotspotRouterForTests} from '@/lib/network/hotspot-gateway';

const env={HOTSPOT_GATEWAY_NETWORKS:'192.168.16.0/21=hs-guest=TEST-HOTSPOT;192.168.8.0/22=hs-meeting=WIFI PHÒNG HỌP'};
const network={cidr:'192.168.16.0/21',server:'hs-guest',ssid:'TEST-HOTSPOT'};

/** Minimal RouterOS REST model: host/active/user/cookie tables. */
function fakeRouter(hosts:Record<string,string>[]){
 const tables:Record<string,Record<string,string>[]>={'/ip/hotspot/host':hosts,'/ip/hotspot/active':[],'/ip/hotspot/user':[],'/ip/hotspot/cookie':[]};
 let id=0;const calls:string[]=[];
 const router={async rawRequest(path:string,method:string,body?:any){
  calls.push(`${method} ${path}`);
  const [base,q]=path.split('?');
  if(method==='GET'){const f=Object.fromEntries(new URLSearchParams(q??''));return tables[base].filter(r=>Object.entries(f).every(([k,v])=>r[k]===v));}
  if(method==='PUT'){tables[base].push({...body,'.id':`*${++id}`});return {};}
  if(method==='DELETE'){const [table,rid]=[base.slice(0,base.lastIndexOf('/')),decodeURIComponent(base.slice(base.lastIndexOf('/')+1))];tables[table]=tables[table].filter(r=>r['.id']!==rid);return {};}
  if(method==='POST'&&base==='/ip/hotspot/active/login'){
   const user=tables['/ip/hotspot/user'].find(u=>u.name===body.user&&u.password===body.password);
   const host=tables['/ip/hotspot/host'].find(h=>h.address===body.ip&&h['mac-address']===body['mac-address']);
   if(!user||!host)throw Error('login failed');
   tables['/ip/hotspot/active'].push({'.id':`*${++id}`,user:body.user,address:body.ip,'mac-address':body['mac-address'],server:host.server,'session-time-left':'3h59m50s'});return {};
  }
  throw Error(`unexpected ${method} ${path}`);
 }};
 setHotspotRouterForTests(async()=>router);
 return {tables,calls};
}
afterEach(()=>setHotspotRouterForTests());

describe('hotspot gateway networks',()=>{
 it('maps source IP ranges to hotspot servers and SSIDs',()=>{
  expect(gatewayNetworks(env)).toHaveLength(2);
  expect(gatewayForIp('192.168.23.250',env)?.server).toBe('hs-guest');
  expect(gatewayForIp('192.168.9.7',env)?.ssid).toBe('WIFI PHÒNG HỌP');
  expect(gatewayForIp('192.168.0.50',env)).toBeNull();
  expect(gatewayForIp(null,env)).toBeNull();
  expect(isGatewaySsid('TEST-HOTSPOT',env)).toBe(true);
  expect(isGatewaySsid('NXBST-2026',env)).toBe(false);
  expect(gatewayForIp('192.168.16.20',{})).toBeNull();
 });
});

describe('hotspot gateway router operations',()=>{
 it('identifies the device only from the router host table',async()=>{
  fakeRouter([{address:'192.168.16.20','mac-address':'AA:BB:CC:00:11:22',server:'hs-guest'}]);
  await expect(resolveHotspotHost('192.168.16.20',network)).resolves.toBe('aa:bb:cc:00:11:22');
  await expect(resolveHotspotHost('192.168.16.21',network)).rejects.toMatchObject({status:409});
 });
 it('rejects a host seen on another hotspot server',async()=>{
  fakeRouter([{address:'192.168.16.20','mac-address':'AA:BB:CC:00:11:22',server:'hs-meeting'}]);
  await expect(resolveHotspotHost('192.168.16.20',network)).rejects.toMatchObject({status:409});
 });
 it('logs in, confirms from the active table, and revokes completely',async()=>{
  const {tables}=fakeRouter([{address:'192.168.16.20','mac-address':'AA:BB:CC:00:11:22',server:'hs-guest'}]);
  await loginHotspotGuest({mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',network,minutes:240});
  expect(tables['/ip/hotspot/user']).toEqual([expect.objectContaining({name:'AA:BB:CC:00:11:22',profile:'wmk-guest','limit-uptime':'240m',server:'hs-guest'})]);
  await expect(readHotspotSession('192.168.16.20',network)).resolves.toMatchObject({mac:'aa:bb:cc:00:11:22',secondsLeft:14390});
  // A second login (e.g. after Reset) replaces the user instead of failing.
  await loginHotspotGuest({mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',network,minutes:30});
  expect(tables['/ip/hotspot/user']).toHaveLength(1);
  expect(tables['/ip/hotspot/active']).toHaveLength(1);
  tables['/ip/hotspot/cookie'].push({'.id':'*c1','mac-address':'AA:BB:CC:00:11:22'});
  await revokeHotspotGuest('aa:bb:cc:00:11:22');
  expect(tables['/ip/hotspot/active']).toHaveLength(0);
  expect(tables['/ip/hotspot/user']).toHaveLength(0);
  expect(tables['/ip/hotspot/cookie']).toHaveLength(0);
  await expect(readHotspotSession('192.168.16.20',network)).resolves.toBeNull();
 });
 it('fails closed when the router refuses the login',async()=>{
  fakeRouter([]);
  await expect(loginHotspotGuest({mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',network,minutes:10})).rejects.toMatchObject({status:503});
  await expect(loginHotspotGuest({mac:'aa:bb:cc:00:11:22',ip:'192.168.16.20',network,minutes:0})).rejects.toMatchObject({status:400});
 });
});

describe('gateway grant window',()=>{
 it('grants until the exact deadline even when less than a minute remains',async()=>{
  const now=Date.now(),end=now+30000;
  await expect(gatewayGrantWindow({id:'c1',endTime:new Date(end)},'aa:bb:cc:00:11:22',now)).resolves.toEqual({minutes:1,expiresAt:end});
  await expect(gatewayGrantWindow({id:'c1',endTime:new Date(now+3600000)},'aa:bb:cc:00:11:22',now)).resolves.toEqual({minutes:60,expiresAt:now+3600000});
 });
 it('refuses only when the campaign has ended',async()=>{
  await expect(gatewayGrantWindow({id:'c1',endTime:new Date(Date.now()-1000)},'aa:bb:cc:00:11:22')).rejects.toMatchObject({status:403});
 });
});

describe('gateway session deadline matches the UniFi work-session policy',()=>{
 const authorizedAt=Date.parse('2026-11-18T01:00:00Z'); // 08:00 Vietnam
 const far=Date.parse('2027-01-01T00:00:00Z');
 it('with "Phiên làm việc" ON lasts until the 13:30 Reset, not 240 minutes',()=>{
  const policy={version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:authorizedAt-86400000};
  expect(gatewaySessionDeadline({campaignId:'c1',campaignEnd:far,mac:'aa:bb:cc:00:11:22',authorizedAt},policy)).toBe(Date.parse('2026-11-18T06:30:00Z'));
 });
 it('with "Phiên làm việc" OFF uses the session minutes',()=>{
  const policy={version:1,sessionMinutes:240,workSessionEnabled:false};
  expect(gatewaySessionDeadline({campaignId:'c1',campaignEnd:far,mac:'aa:bb:cc:00:11:22',authorizedAt},policy)).toBe(authorizedAt+240*60000);
 });
 it('meeting grants last until the meeting ends',()=>{
  expect(gatewaySessionDeadline({campaignId:'meeting_m1',campaignEnd:authorizedAt+6*3600000,mac:'aa:bb:cc:00:11:22',authorizedAt},null)).toBe(authorizedAt+6*3600000);
 });
});

describe('once-a-day (00:59) Reset schedule',()=>{
 const authorizedAt=Date.parse('2026-11-18T01:00:00Z'); // 08:00 Vietnam
 const far=Date.parse('2027-01-01T00:00:00Z');
 it('skips 13:30 and lasts until 00:59 the next night',()=>{
  const policy={version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:authorizedAt-86400000,workResetMode:'nightly'};
  expect(gatewaySessionDeadline({campaignId:'c1',campaignEnd:far,mac:'aa:bb:cc:00:11:22',authorizedAt},policy)).toBe(Date.parse('2026-11-18T17:59:00Z'));
 });
 it('a login after midnight but before 00:59 still ends at that 00:59',()=>{
  const policy={version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:0,workResetMode:'nightly'};
  const t=Date.parse('2026-11-18T17:30:00Z'); // 00:30 Vietnam
  expect(gatewaySessionDeadline({campaignId:'c1',campaignEnd:far,mac:'aa:bb:cc:00:11:22',authorizedAt:t},policy)).toBe(Date.parse('2026-11-18T17:59:00Z'));
 });
});
