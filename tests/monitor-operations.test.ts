import {describe,it,expect} from 'vitest';
import {dhcpAlertOperations,dhcpOperations,apOperations,workerOperations,certificateOperations} from '@/lib/monitor/operations';

describe('operational health evidence',()=>{
 it('alerts at below 20% DHCP availability and identifies each conflict without releasing it',()=>{
  const result=dhcpOperations([{name:'lan',total:'100',available:'19'}],[{address:'192.168.0.103',status:'conflict'},{address:'192.168.0.104',status:'bound'}]);
  expect(result.pools[0].metrics['dhcp.free.percent']).toBe(19);
  expect(result.alerts.map(a=>a.code)).toEqual(['dhcp-pool-low:lan','dhcp-conflict:192.168.0.103']);
  expect(dhcpOperations([{name:'ok',total:100,available:20}],[]).alerts).toEqual([]);
 });
 it('does not turn missing or inconsistent DHCP counters into a healthy pool',()=>{
  for(const pool of [{name:'missing'},{name:'zero',total:0,available:0},{name:'invalid',total:100,available:101}])expect(dhcpOperations([pool],[]).pools[0].metrics['dhcp.free.percent']).toBeUndefined();
 });
 it('uses the existing AP snapshot and ignores an offline or wireless uplink speed',()=>{
  expect(apOperations({state:1,type:'uap',uplink:{type:'wire',speed:100}})).toEqual({'uplink.mbps':100});
  expect(apOperations({state:0,type:'uap',uplink:{type:'wire',speed:100}})).toEqual({});
  expect(apOperations({state:1,type:'uap',uplink:{type:'wireless',speed:300}})).toEqual({});
  expect(apOperations({state:1,type:'uap'})).toEqual({});
 });
 it('reports stale or missing worker timestamps and current failures separately',()=>{
  const now=Date.parse('2026-11-09T12:00:00Z');
  expect(workerOperations({lastRunAt:'2026-11-09T11:50:00Z',failed:0},now)).toMatchObject({'worker.age.seconds':600,'worker.failed.count':0});
  expect(workerOperations(null,now)).toEqual({'worker.heartbeat.missing':1});
  expect(workerOperations({lastRunAt:'invalid'},now)).toEqual({'worker.heartbeat.missing':1});
  expect(workerOperations({lastRunAt:'2026-11-09T12:00:01Z'},now)).toEqual({'worker.heartbeat.missing':1});
 });
 it('measures certificate remaining days including expired certificates',()=>{
  const now=Date.parse('2026-11-09T12:00:00Z');
  expect(certificateOperations('2026-11-29T12:00:00Z',now)).toEqual({'tls.remaining.days':20});
  expect(certificateOperations('2026-11-08T12:00:00Z',now)).toEqual({'tls.remaining.days':-1});
  expect(()=>certificateOperations('invalid',now)).toThrow();
 });
});

import {vi,afterEach} from 'vitest';
const fixture=vi.hoisted(()=>({gates:new Set<string>(),logs:[] as any[],values:new Map<string,string>(),tlsExpiry:'' as string,tlsOptions:{} as any}));
vi.mock('@/lib/redis',()=>({redis:{set:async(key:string)=>{if(fixture.gates.has(key))return null;fixture.gates.add(key);return 'OK'},get:async(key:string)=>fixture.values.get(key)||null}}));
vi.mock('@/lib/monitor/logs',()=>({enqueueLog:async(value:any)=>fixture.logs.push(value)}));
vi.mock('node:tls',async()=>{const {EventEmitter}=await import('node:events');return {connect:(options:any)=>{fixture.tlsOptions=options;const socket:any=new EventEmitter();socket.setTimeout=()=>socket;socket.destroy=()=>{};socket.getPeerCertificate=()=>({valid_to:fixture.tlsExpiry});queueMicrotask(()=>socket.emit('secureConnect'));return socket;}}});
import {collectDhcpOperations,collectWorkerOperations,collectCertificateOperations} from '@/lib/monitor/operations-collector';
afterEach(()=>{fixture.gates.clear();fixture.logs.length=0;fixture.values.clear();vi.unstubAllEnvs()});
it('limits DHCP reads to four GETs per five minutes and keeps each new conflict visible',async()=>{
 const observations:any[]=[];const read=vi.fn(async(path:string)=>path==='/ip/dhcp-server'?[{name:'dhcp-lan',disabled:'false'}]:path==='/ip/pool'?[{name:'lan',available:90,total:100}]:path==='/ip/dhcp-server/lease'?[{status:'conflict',address:'192.168.3.187'}]:[]);
 await collectDhcpOperations({rawGet:read},'router',async o=>{observations.push(o)});
 await collectDhcpOperations({rawGet:read},'router',async o=>{observations.push(o)});
 expect(read.mock.calls.map(c=>c[0])).toEqual(['/ip/dhcp-server','/ip/pool','/ip/dhcp-server/lease','/ip/dhcp-server/alert']);
 expect(observations.find(o=>o.key==='dhcp.router.conflicts')?.metrics).toEqual({'dhcp.conflicts.count':1});
 expect(fixture.logs.some(l=>l.message.includes('192.168.3.187'))).toBe(true);
});
it('never publishes zero conflicts or free capacity when DHCP collection fails',async()=>{
 const observations:any[]=[];await collectDhcpOperations({rawGet:async()=>{throw Error('offline')}},'router',async o=>{observations.push(o)});
 expect(observations).toEqual([]);expect(fixture.logs.some(l=>l.severity==='warning')).toBe(true);
});
it('alerts when an enabled worker heartbeat has disappeared',async()=>{
 vi.stubEnv('CAMPAIGN_HOTSPOT_ENABLED','true');const observations:any[]=[];
 await collectWorkerOperations(async o=>{observations.push(o)});
 expect(observations.find(o=>o.key==='worker.campaign-session')?.metrics).toEqual({'worker.heartbeat.missing':1});
 expect(fixture.logs.length).toBe(2);
});

it('observes served certificate expiry hourly and records failures without a fake valid expiry',async()=>{
 vi.stubEnv('PORTAL_PUBLIC_URL','https://portal.test');fixture.tlsExpiry=new Date(Date.now()+20*86400000).toISOString();const observations:any[]=[];
 await collectCertificateOperations(async o=>{observations.push(o)});await collectCertificateOperations(async o=>{observations.push(o)});
 expect(observations).toHaveLength(1);expect(observations[0].metrics['tls.remaining.days']).toBeCloseTo(20,2);expect(observations[0].metrics['tls.check.failed']).toBe(0);expect(fixture.tlsOptions.servername).toBe('portal.test');
 expect(fixture.logs.some(l=>l.message.includes('30 days'))).toBe(true);
 fixture.gates.clear();fixture.tlsExpiry='';observations.length=0;
 await collectCertificateOperations(async o=>{observations.push(o)});
 expect(observations[0].metrics).toEqual({'tls.check.failed':1});
});
it('derives conservative capacity from actual RouterOS range records and unique reserved lease addresses',()=>{
 const result=dhcpOperations([{name:'lan',ranges:'192.168.0.2-192.168.0.10,192.168.0.8-192.168.0.12'}],[{address:'192.168.0.2',status:'bound'},{address:'192.168.0.2',status:'bound'},{address:'192.168.0.3',status:'conflict'},{address:'192.168.0.4',status:'waiting'},{address:'192.168.2.1',status:'bound'}]);
 expect(result.pools[0].metrics['dhcp.free.count']).toBe(8);
 expect(result.pools[0].metrics['dhcp.free.percent']).toBeCloseTo(8/11*100);
 expect(dhcpOperations([{name:'invalid',ranges:'192.168.0.20-192.168.0.2'}],[]).pools[0].metrics).toEqual({});
});
it('separates legacy scope backlog from blocked current work without hiding it',()=>{
 const metrics=workerOperations({lastRunAt:new Date().toISOString(),blocked:0,legacyBlocked:10,failed:0});
 expect(metrics['worker.blocked.count']).toBe(0);expect(metrics['worker.legacyBlocked.count']).toBe(10);
});
it('parses unknown DHCP servers independently from ARP conflict leases',()=>{
 const result=dhcpAlertOperations([{interface:'bridge',disabled:'false','unknown-server':'AA:BB:CC:DD:EE:FF,11:22:33:44:55:66'},{interface:'other',disabled:true,'unknown-server':'AA:BB:CC:DD:EE:FF'}]);
 expect(result.metrics).toEqual({'dhcp.alert.enabled.count':1,'dhcp.unknownServers.count':2});
 expect(result.alerts).toHaveLength(2);expect(result.alerts[0].code).toContain('dhcp-unknown-server:');
 expect(dhcpAlertOperations([]).metrics['dhcp.alert.enabled.count']).toBe(0);
});
it('collects DHCP alerts independently when the alert endpoint is unavailable',async()=>{
 const observations:any[]=[];await collectDhcpOperations({rawGet:async path=>{if(path==='/ip/dhcp-server/alert')throw Error('unsupported');return path==='/ip/dhcp-server'?[{name:'dhcp-lan'}]:path==='/ip/pool'?[{name:'lan',available:90,total:100}]:[]}},'router',async o=>{observations.push(o)});
 expect(observations.some(o=>o.key==='dhcp.router.conflicts')).toBe(true);
 expect(observations.some(o=>o.key==='dhcp.router.alerts')).toBe(false);
 expect(fixture.logs.some(l=>l.metadata.code==='dhcp-alert-source-unavailable')).toBe(true);
});
it('marks DHCP conflict polling not applicable on bridges without a DHCP server and does not warn unless alert coverage is expected',async()=>{
 const observations:any[]=[];const read=vi.fn(async(path:string)=>path==='/ip/dhcp-server'?[]:path==='/ip/dhcp-server/alert'?[]:[]);
 await collectDhcpOperations({rawGet:read},'edge-bridge',async o=>{observations.push(o)});
 expect(read.mock.calls.map(c=>c[0])).toEqual(['/ip/dhcp-server','/ip/dhcp-server/alert']);
 expect(observations.find(o=>o.key==='dhcp.edge-bridge.conflicts')).toMatchObject({status:'not-applicable',metrics:{}});
 expect(observations.find(o=>o.key==='dhcp.edge-bridge.alerts')?.metrics).toMatchObject({'dhcp.alert.expected':0,'dhcp.alert.enabled.count':0});
 expect(fixture.logs.some(l=>l.metadata.code==='dhcp-alert-unconfigured')).toBe(false);
});
it('warns when DHCP alert coverage is explicitly expected but absent',async()=>{
 const read=vi.fn(async(path:string)=>path==='/ip/dhcp-server'?[]:path==='/ip/dhcp-server/alert'?[]:[]);
 await collectDhcpOperations({rawGet:read},'access-switch',async()=>{}, {alertExpected:true});
 expect(fixture.logs.some(l=>l.metadata.code==='dhcp-alert-unconfigured')).toBe(true);
});
it('alerts slow accepted grants separately from recovery backlog without polling APs',async()=>{
 vi.stubEnv('CAMPAIGN_HOTSPOT_ENABLED','true');vi.stubEnv('PORTAL_DURABLE_CONNECT_ENABLED','true');
 fixture.values.set('portal-grant:status',JSON.stringify({lastRunAt:new Date().toISOString(),pending:2,pendingOldestAgeMs:16000,recoveryOldestAgeMs:61000,failed:0}));
 const observations:any[]=[];await collectWorkerOperations(async o=>{observations.push(o)});
 expect(observations.find(o=>o.key==='worker.portal-grant')?.metrics['worker.pendingOldestAgeMs']).toBe(16000);
 expect(fixture.logs.some(l=>l.metadata.code==='portal-grant-slow')).toBe(true);expect(fixture.logs.some(l=>l.metadata.code==='portal-recovery-slow')).toBe(true);
});
it('does not infer DHCP Alert configuration from malformed rows',()=>{
 expect(dhcpAlertOperations([{status:'bound'},{}]).metrics).toEqual({'dhcp.alert.enabled.count':0,'dhcp.unknownServers.count':0});
});
