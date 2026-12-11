import {afterEach,beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({campaign:null as any,rows:new Map<string,any>(),kv:new Map<string,string>(),authorize:vi.fn(),pulse:vi.fn(),blocking:vi.fn(),blocks:vi.fn(),health:vi.fn(),association:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:async({where}:any)=>m.rows.get(where.key)??null},campaign:{findUnique:async()=>m.campaign}}}));
vi.mock('@/lib/redis',()=>({redis:{get:async(k:string)=>m.kv.get(k)??null,set:vi.fn(async(k:string,v:string,...args:any[])=>{if(args.includes('NX')&&m.kv.has(k))return null;m.kv.set(k,v);return 'OK';})}}));
vi.mock('@/lib/network/campaign-sessions',()=>({sessionKey:(s:any)=>`session:${s.mac}`,parseGuestSession:(s:any)=>s,withGuestLease:async(_k:string,fn:any)=>fn(async()=>{}),authorizeTimedGuest:m.authorize}));
vi.mock('@/lib/network/unifi-guest-pulse',()=>({ownedGuestPulseBlocking:m.blocking,readBlockingGuestPulses:m.blocks,pulseUniFiGuest:m.pulse}));
vi.mock('@/lib/network/portal-origin-readiness',()=>({assertPortalOriginReady:m.health}));
vi.mock('@/lib/network/unifi-portal-association',()=>({readUnifiPortalAssociation:m.association}));
import {recoverPendingPortalGrant,observePortalDiscovery,markPortalActivity} from '@/lib/network/portal-recovery';
const scope={campaignId:'c',connectionId:'conn',site:'s',wlanId:'w',ssid:'Open',mac:'02:01:02:03:04:05',apMac:'02:05:04:03:02:01'};
const station={mac:scope.mac,ap_mac:scope.apMac,essid:scope.ssid,wlanconf_id:'w',is_wired:false,authorized:false,apControlVerified:true,apRxBytes:1,apTrafficObservedAt:0};
const client:any={siteRequest:vi.fn(async()=>({data:[]}))};
beforeEach(()=>{vi.clearAllMocks();m.rows.clear();m.kv.clear();m.blocking.mockResolvedValue(false);m.blocks.mockResolvedValue([]);m.health.mockResolvedValue(undefined);m.association.mockImplementation(async()=>({...station,apRxBytes:3,apTrafficObservedAt:Date.now()}));m.pulse.mockResolvedValue(true);vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-10T06:30:00Z'));station.apTrafficObservedAt=Date.now();station.apRxBytes=1;vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
it('retries only accepted still-valid pending consent, preserving original generation and deadline',async()=>{
 const s={...scope,version:1 as const,state:'pending' as const,authorizedAt:Date.now()-120000,expiresAt:Date.now()+3600000,authorizationPendingUntil:Date.now()-60000,authorizationResetEpoch:'epoch'};
 await recoverPendingPortalGrant(s,client,new Date(s.expiresAt),async()=>station);await recoverPendingPortalGrant(s,client,new Date(s.expiresAt),async()=>station);
 expect(m.authorize).toHaveBeenCalledTimes(1);expect(m.authorize.mock.calls[0].slice(5,7)).toEqual(['epoch',s]);
 for(const patch of [{state:'revoked'},{resetRequired:true},{expiresAt:0},{authorizationPendingUntil:0},{authorizationResetEpoch:undefined}])await recoverPendingPortalGrant({...s,...patch} as any,client,new Date(s.expiresAt),async()=>station);
 expect(m.authorize).toHaveBeenCalledTimes(1);
});
it('waits before a single durable discovery nudge and never creates Internet consent',async()=>{
 expect(await observePortalDiscovery(scope,station,client)).toBe('waiting');vi.setSystemTime(Date.now()+31000);station.apRxBytes++;station.apTrafficObservedAt=Date.now();
 expect(await observePortalDiscovery(scope,station,client)).toBe('nudged');expect(m.pulse).toHaveBeenCalledWith(client,expect.objectContaining({expiresAt:0}),expect.any(Function),undefined,expect.objectContaining({holdMs:10000,deferRelease:true}));
 expect(await observePortalDiscovery(scope,station,client)).toBe('waiting');expect(m.authorize).not.toHaveBeenCalled();expect(m.pulse).toHaveBeenCalledTimes(1);
});
it('leaves a client viewing Portal, a new consent or an authorized/unknown radio alone',async()=>{
 await observePortalDiscovery(scope,station,client);vi.setSystemTime(Date.now()+31000);station.apRxBytes++;station.apTrafficObservedAt=Date.now();await markPortalActivity(scope);
 expect(await observePortalDiscovery(scope,station,client)).toBe('waiting');m.kv.clear();await observePortalDiscovery(scope,station,client);vi.setSystemTime(Date.now()+31000);station.apRxBytes++;station.apTrafficObservedAt=Date.now();
 m.rows.set(`session:${scope.mac}`,{value:{...scope,state:'pending',expiresAt:Date.now()+3600000}});
 expect(await observePortalDiscovery(scope,station,client)).toBe('skipped');m.rows.clear();
 for(const patch of [{authorized:true},{apControlVerified:false},{essid:'foreign'},{wlanconf_id:'other'}])expect(await observePortalDiscovery(scope,{...station,...patch},client)).toBe('skipped');expect(m.pulse).not.toHaveBeenCalled();
});
it('does not disconnect anyone when Portal health fails or another pulse occupies the AP',async()=>{
 await observePortalDiscovery(scope,station,client);vi.setSystemTime(Date.now()+31000);station.apRxBytes++;station.apTrafficObservedAt=Date.now();m.health.mockRejectedValueOnce(Error('unavailable'));
 await expect(observePortalDiscovery(scope,station,client)).rejects.toThrow();expect(m.pulse).not.toHaveBeenCalled();
 m.blocks.mockResolvedValue([{association:{apMac:scope.apMac}}]);expect(await observePortalDiscovery(scope,station,client)).toBe('waiting');expect(m.pulse).not.toHaveBeenCalled();
});

it('accepts an explicitly stored empty reset epoch without confusing it with missing consent metadata',async()=>{
 const s={...scope,version:1 as const,state:'pending' as const,authorizedAt:Date.now()-120000,expiresAt:Date.now()+3600000,authorizationPendingUntil:Date.now()-60000,authorizationResetEpoch:''};
 await recoverPendingPortalGrant(s,client,new Date(s.expiresAt),async()=>station);expect(m.authorize).toHaveBeenCalledTimes(1);
});

it('never pulses sleeping, administratively blocked or traffic-unproven stations',async()=>{
 for(const patch of [{apRxBytes:undefined},{apTrafficObservedAt:Date.now()-60000},{blocked:true},{is_blocked:true}])expect(await observePortalDiscovery(scope,{...station,...patch},client)).toBe('skipped');
 await observePortalDiscovery(scope,station,client);vi.setSystemTime(Date.now()+31000);station.apTrafficObservedAt=Date.now();
 expect(await observePortalDiscovery(scope,station,client)).toBe('waiting');expect(m.pulse).not.toHaveBeenCalled();
});
it('reserves one discovery pulse per AP even for different MAC leases in the same tick',async()=>{
 const second={...scope,mac:'02:01:02:03:04:06'};
 await observePortalDiscovery(scope,station,client);await observePortalDiscovery(second,{...station,mac:second.mac},client);
 vi.setSystemTime(Date.now()+31000);station.apRxBytes++;station.apTrafficObservedAt=Date.now();
 await observePortalDiscovery(scope,station,client);
 expect(await observePortalDiscovery(second,{...station,mac:second.mac},client)).toBe('waiting');expect(m.pulse).toHaveBeenCalledTimes(1);
});
it('restarts the observation window after a long sleep instead of disconnecting on wake',async()=>{
 await observePortalDiscovery(scope,station,client);vi.setSystemTime(Date.now()+180000);station.apRxBytes++;station.apTrafficObservedAt=Date.now();
 expect(await observePortalDiscovery(scope,station,client)).toBe('waiting');expect(m.pulse).not.toHaveBeenCalled();
});

it('F-841a667ac2: recovery re-checks the campaign before the native grant',async()=>{
 const s={...scope,version:1 as const,state:'pending' as const,authorizedAt:Date.now()-120000,expiresAt:Date.now()+3600000,authorizationPendingUntil:Date.now()-60000,authorizationResetEpoch:'epoch'};
 await recoverPendingPortalGrant(s,client,new Date(s.expiresAt),async()=>station);
 const beforeNative=m.authorize.mock.calls[0][8] as ()=>Promise<void>;
 for(const campaign of [null,{active:false,endTime:new Date(Date.now()+3600000),ssid:'Open',wlanConfId:'w'},{active:true,endTime:new Date(Date.now()-1),ssid:'Open',wlanConfId:'w'},{active:true,endTime:new Date(Date.now()+3600000),ssid:'Other',wlanConfId:'w'},{active:true,endTime:new Date(Date.now()+3600000),ssid:'Open',wlanConfId:'w2'}]){
  m.campaign=campaign;await expect(beforeNative()).rejects.toMatchObject({status:403});
 }
 m.campaign={active:true,endTime:new Date(Date.now()+3600000),ssid:'Open',wlanConfId:'w'};await expect(beforeNative()).resolves.toBeUndefined();
});
