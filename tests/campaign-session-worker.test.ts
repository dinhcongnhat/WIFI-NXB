import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({find:vi.fn(),owned:vi.fn(),resolve:vi.fn(),request:vi.fn(),expire:vi.fn(),release:vi.fn(),retarget:vi.fn(),effective:vi.fn(),approval:vi.fn(),set:vi.fn(),eval:vi.fn(),sweep:vi.fn(),pulses:vi.fn(),adopt:vi.fn(),assoc:vi.fn(),health:vi.fn(),policies:[] as any[]}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findMany:m.find,findUnique:m.owned}}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set,eval:m.eval}}));
vi.mock('@/lib/network/portal-origin-readiness',()=>({assertPortalOriginReady:m.health}));
vi.mock('@/lib/network/unifi-portal-association',()=>({readUnifiPortalAssociation:m.assoc}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:m.resolve}));
vi.mock('@/lib/network/campaign-hotspot',()=>({configuredHotspotSites:()=>['s1'],hotspotClient:()=>({siteRequest:m.request}),controllerRows:(r:any)=>r.data,effectiveHotspotCampaigns:m.effective,readHotspotWlans:async()=> (await m.request('rest/wlanconf')).data}));
vi.mock('@/lib/network/campaign-sessions',async importOriginal=>({...await importOriginal<any>(),adoptRollingWorkSession:m.adopt,expireTimedGuest:m.expire,releaseTimedGuest:m.release,retargetExemptSession:m.retarget}));
vi.mock('@/lib/network/unifi-exempt-store',()=>({readDeviceExemption:m.approval}));
vi.mock('@/lib/network/campaign-session-management',()=>({resetWorkSessionCampaign:m.sweep}));
vi.mock('@/lib/network/unifi-guest-pulse',async original=>({...await original<any>(),readBlockingGuestPulses:m.pulses}));
import {runCampaignSessionTick} from '@/lib/network/campaign-session-worker';
const session={version:1,state:'active',campaignId:'c',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac:'aa:bb:cc:dd:ee:ff',apMac:'11:22:33:44:55:66',authorizedAt:1,expiresAt:2};
beforeEach(()=>{vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','360');
 vi.resetAllMocks();m.pulses.mockResolvedValue([]);m.adopt.mockResolvedValue('adopted');m.policies=[];m.sweep.mockResolvedValue({queued:0,notQueued:0});process.env.CAMPAIGN_HOTSPOT_ENABLED='true';process.env.APP_SERVER_MODE='backend';
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:session}]);
 m.owned.mockResolvedValue({value:{version:1,connectionId:'conn',site:'s1',wlans:[{wlanId:'w1',originalGuest:false}]}});
 m.resolve.mockResolvedValue({id:'conn'});m.set.mockResolvedValue('OK');m.eval.mockResolvedValue(1);m.expire.mockResolvedValue('revoked');
 m.request.mockResolvedValue({data:[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]});
});
it('expires durable due sessions on their owned open WLAN and emits operational status',async()=>{await runCampaignSessionTick();expect(m.expire).toHaveBeenCalledTimes(1);expect(m.set.mock.calls.some(c=>c[0]==='campaign-session:status'&&JSON.parse(c[1]).revoked===1)).toBe(true);});
it('never contacts a controller when all sessions are unexpired or the feature is off',async()=>{m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{value:{...session,expiresAt:Date.now()+60000}}]);await runCampaignSessionTick();expect(m.resolve).not.toHaveBeenCalled();process.env.CAMPAIGN_HOTSPOT_ENABLED='false';await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();});
it('does not expire sessions on WPA, unowned, disabled or foreign-connection WLANs',async()=>{
 for(const patch of [{security:'wpapsk'},{is_guest:false},{enabled:false}]){m.request.mockResolvedValue({data:[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true,...patch}]});await runCampaignSessionTick();}
 m.owned.mockResolvedValue(null);await runCampaignSessionTick();m.resolve.mockResolvedValue({id:'other'});await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();
});
it('retains failed expirations for the next tick and reports an error',async()=>{m.expire.mockRejectedValue(Error('offline'));await runCampaignSessionTick();expect(m.set.mock.calls.some(c=>c[0]==='campaign-session:status'&&JSON.parse(c[1]).status==='needs-attention')).toBe(true);});
it('reports only fixed operation names when native expiry fails',async()=>{
 m.expire.mockRejectedValue(Object.assign(Error('private controller detail'),{sessionStage:'reconnect'}));
 await runCampaignSessionTick();const status=m.set.mock.calls.find(c=>c[0]==='campaign-session:status')![1];
 expect(JSON.parse(status).failureStages.reconnect).toBe(1);expect(status).not.toContain('private controller detail');
});
it('handles a current live expiry before old offline records and bounds historical cleanup',async()=>{
 const records=Array.from({length:12},(_,i)=>{const mac=`02:00:00:00:00:${i.toString(16).padStart(2,'0')}`;return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac}};});
 const current=records[11];
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:records);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[{mac:current.value.mac,is_wired:false,essid:'Open',ap_mac:session.apMac}]:[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 await runCampaignSessionTick();expect(m.expire.mock.calls[0][0]).toBe(current.key);expect(m.expire.mock.calls.length).toBeLessThan(12);
});
it('expires live sessions with at most four concurrent operations and drains them before historical cleanup',async()=>{
 const records=Array.from({length:8},(_,i)=>{const mac=`02:03:00:00:00:${i.toString(16).padStart(2,'0')}`;return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac}};});
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:records);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?records.slice(0,6).map(r=>({mac:r.value.mac,is_wired:false,essid:'Open',ap_mac:session.apMac})):[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 const release=new Map<string,()=>void>();let running=0,peak=0,drain=false;
 m.expire.mockImplementation(async(key:string)=>{
  running++;peak=Math.max(peak,running);
  if(records.slice(0,6).some(r=>r.key===key)&&!drain)await new Promise<void>(resolve=>release.set(key,resolve));
  running--;if(key===records[0].key)throw Object.assign(Error('private AP failure'),{sessionStage:'reconnect'});return 'revoked';
 });
 const tick=runCampaignSessionTick();
 try{
  await vi.waitFor(()=>expect(release.size).toBe(4));expect(m.expire).toHaveBeenCalledTimes(4);
  release.get(records[0].key)!();await vi.waitFor(()=>expect(release.has(records[4].key)).toBe(true));
  release.get(records[1].key)!();await vi.waitFor(()=>expect(release.has(records[5].key)).toBe(true));
  expect(m.expire.mock.calls.map(call=>call[0])).toEqual(records.slice(0,6).map(r=>r.key));expect(peak).toBe(4);
 }finally{drain=true;for(const done of Array.from(release.values()))done();await tick;}
 expect(m.expire).toHaveBeenCalledTimes(8);const status=JSON.parse(m.set.mock.calls.find(c=>c[0]==='campaign-session:status')![1]);
 expect(status).toMatchObject({revoked:7,failed:1,failureStages:{reconnect:1}});
});
it('rotates historical cleanup so a persistent first batch cannot starve later revoked records',async()=>{
 const records=Array.from({length:7},(_,i)=>{const mac=`02:01:00:00:00:${i.toString(16).padStart(2,'0')}`;return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac,state:'revoked',cachePending:['22:33:44:55:66:88']}};});
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:records);m.expire.mockResolvedValue('waiting');
 for(let tick=0;tick<3;tick++)await runCampaignSessionTick();
 expect(new Set(m.expire.mock.calls.map(call=>call[0])).size).toBe(7);
});

it('retires due sessions after confirmed guest policy cleanup rather than blocking forever',async()=>{
 m.owned.mockResolvedValue({value:{version:1,connectionId:'conn',site:'s1',wlans:[]}});m.request.mockResolvedValue({data:[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:false}]});
 await runCampaignSessionTick();expect(m.release).toHaveBeenCalledTimes(1);expect(m.expire).not.toHaveBeenCalled();
 expect(m.set.mock.calls.some(c=>c[0]==='campaign-session:status'&&JSON.parse(c[1]).status==='healthy'&&JSON.parse(c[1]).released===1)).toBe(true);
});

it('revokes a removed exemption after roaming to a different campaign, including a released old ledger',async()=>{
 const old={...session,accessMode:'exempt',state:'released',expiresAt:Date.now()+86400000};
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:old}]);m.approval.mockResolvedValue(null);
 m.owned.mockResolvedValue({value:{version:1,connectionId:'conn',site:'s1',wlans:[{wlanId:'w2',originalGuest:false}]}});
 const next={...old,state:'pending',expiresAt:0,campaignId:'c2',wlanId:'w2',ssid:'Open2'};m.retarget.mockResolvedValue(next);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[{mac:session.mac,ap_mac:session.apMac,essid:'Open2',wlanconf_id:'w2',is_wired:false}]:[{_id:'w2',name:'Open2',security:'open',enabled:true,is_guest:true}]}));
 m.effective.mockResolvedValue([{id:'c2',ssid:'Open2',unifiSite:'s1',wlanConfId:'w2',active:true,startTime:new Date(Date.now()-1000),endTime:new Date(Date.now()+600000),template:{publishedRevision:{id:'r'}}}]);
 await runCampaignSessionTick();expect(m.retarget).toHaveBeenCalled();expect(m.expire).toHaveBeenCalledWith(expect.any(String),expect.anything(),next);
});
it('does not contact a controller for currently approved exemption ledgers',async()=>{
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:{...session,accessMode:'exempt'}}]);m.approval.mockResolvedValue({enabled:true});
 await runCampaignSessionTick();expect(m.resolve).not.toHaveBeenCalled();
});
it('continues cache cleanup on revoked sessions with an offline AP pending',async()=>{
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:{...session,state:'revoked',cachePending:['22:33:44:55:66:88']}}]);
 await runCampaignSessionTick();expect(m.expire).toHaveBeenCalledTimes(1);
});
it('does not race the portal by revoking a newly accepted grant during its confirmation window',async()=>{
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:{...session,state:'pending',expiresAt:Date.now()+60000,authorizationPendingUntil:Date.now()+45000}}]);
 await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();expect(m.resolve).not.toHaveBeenCalled();
});
it('reconciles a legacy active grant before the work-session boundary instead of waiting for its old expiry',async()=>{
 const time=Date.now();m.policies=[{key:'campaignHotspot:sessionPolicy:c',value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:time-1000}}];
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:{...session,authorizedAt:time-1000,expiresAt:time+86400000}}]);
 await runCampaignSessionTick();expect(m.expire).toHaveBeenCalledTimes(1);
});
it('runs a durable boundary sweep even without tracked sessions and reports incomplete sweeps',async()=>{
 m.policies=[{key:'campaignHotspot:sessionPolicy:c',value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1}}];
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[]);
 m.sweep.mockResolvedValue({queued:0,notQueued:1});await runCampaignSessionTick();expect(m.sweep).toHaveBeenCalledTimes(1);
 expect(m.set.mock.calls.some(c=>c[0]==='campaign-session:status'&&JSON.parse(c[1]).status==='needs-attention')).toBe(true);
});
it('does not regrant a bounded native floor before the software deadline, but processes it at the boundary',async()=>{
 const {vi:clock}=await import('vitest');clock.useFakeTimers({toFake:['Date']});clock.setSystemTime('2026-11-03T05:59:30Z');
 try{
  m.policies=[{key:'campaignHotspot:sessionPolicy:c',value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.parse('2026-11-03T05:00:00Z')}}];
  m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:{...session,authorizedAt:Date.parse('2026-11-03T05:58:30Z'),expiresAt:Date.parse('2026-11-03T06:00:00Z'),nativeExpiresAt:Date.parse('2026-11-03T05:59:30Z')}}]);
  await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();
  clock.setSystemTime('2026-11-03T06:00:00Z');await runCampaignSessionTick();expect(m.expire).toHaveBeenCalledTimes(1);
 }finally{clock.useRealTimers();}
});
it.each(['2026-11-03T06:00:00Z','2026-11-03T17:59:00Z'])('prioritizes newly due controller-absent guests over historical cleanup at %s',async time=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(time);
 try{
  const records=Array.from({length:12},(_,i)=>{const mac=`02:08:00:00:00:${i.toString(16).padStart(2,'0')}`;return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac}};});
  records[11].value.expiresAt=Date.now();m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:records);
  await runCampaignSessionTick();expect(m.expire.mock.calls[0][0]).toBe(records[11].key);
 }finally{vi.useRealTimers();}
});
it('defers durable retry windows and reports fixed failure reasons without private details',async()=>{
 m.expire.mockRejectedValue(Object.assign(Error('AP timeout private-address'),{sessionStage:'reconnect'}));await runCampaignSessionTick();
 const status=m.set.mock.calls.find(c=>c[0]==='campaign-session:status')![1];expect(JSON.parse(status).failureReasons['ap-timeout']).toBe(1);expect(status).not.toContain('private-address');
 m.expire.mockClear();m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value:{...session,retryAt:Date.now()+60000}}]);
 await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();
});
it('counts a busy MAC lease as deferred rather than a controller failure',async()=>{
 const {CampaignHotspotError}=await import('@/lib/network/campaign-hotspot-policy');m.expire.mockRejectedValue(new CampaignHotspotError('busy',409));await runCampaignSessionTick();
 const status=JSON.parse(m.set.mock.calls.find(c=>c[0]==='campaign-session:status')![1]);expect(status).toMatchObject({failed:0,deferred:1});
});
it('keeps a recently reset waiting guest in the foreground even after controller association disappears',async()=>{
 const records=Array.from({length:12},(_,i)=>{const mac=`02:09:00:00:00:${i.toString(16).padStart(2,'0')}`;return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac,state:'waiting',resetQueuedAt:i===11?Date.now():1}};});
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:records);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[]:[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 await runCampaignSessionTick();expect(m.expire.mock.calls[0][0]).toBe(records[11].key);
});
it('rolling reset leaves later slots online and processes at most one due device per AP in a tick',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');
 const records=Array.from({length:12},(_,i)=>{const mac=`02:06:00:00:00:${i.toString(16).padStart(2,'0')}`;return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac,expiresAt:i<9?Date.now()-1000:Date.now()+600000}};});
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:records);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?records.map((r,i)=>({mac:r.value.mac,is_wired:false,essid:'Open',ap_mac:`02:10:00:00:00:0${Math.floor(i/3)}`})):[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 try{await runCampaignSessionTick();const called=m.expire.mock.calls.map(c=>c[0]);expect(called).toHaveLength(3);expect(new Set(called.map(k=>Math.floor(records.findIndex(r=>r.key===k)/3))).size).toBe(3);expect(called.some(k=>records.slice(9).some(r=>r.key===k))).toBe(false);}
 finally{vi.unstubAllEnvs();}
});

it('does not start another reset on an AP while a prior durable pulse is still blocking across ticks',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');
 m.pulses.mockResolvedValue([{association:{apMac:session.apMac}}]);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[{mac:session.mac,is_wired:false,essid:'Open',ap_mac:session.apMac}]:[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 try{await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();m.pulses.mockResolvedValue([]);await runCampaignSessionTick();expect(m.expire).toHaveBeenCalledTimes(1);}
 finally{vi.unstubAllEnvs();}
});
it('simulates 100 MACs through13:00 with roaming, sleeping clients and new-period consent without a fleet cutoff',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');
 const base=Date.parse('2026-11-10T06:00:00Z');vi.setSystemTime(base-3600000);
 const {nextWorkSessionBoundary}=await import('@/lib/network/campaign-session-policy');
 const records=Array.from({length:100},(_,i)=>{const mac=`02:07:00:00:00:${i.toString(16).padStart(2,'0')}`;const expiresAt=nextWorkSessionBoundary(Date.now(),mac);return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac,authorizedAt:Date.now(),expiresAt,workResetAt:expiresAt,apMac:`02:10:00:00:00:${(i%10).toString(16).padStart(2,'0')}`}};});
 const started=new Map<string,number>(),pulses=new Map<string,number>();let largestDelay=0;
 const currentAp=(i:number)=>`02:10:00:00:00:${((i+(Date.now()>=base+600000?1:0))%10).toString(16).padStart(2,'0')}`;
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?[]:records);
 m.pulses.mockImplementation(async()=>Array.from(pulses).filter(([,end])=>end>Date.now()).map(([apMac])=>({association:{apMac}})));
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?records.filter((_,i)=>i%5!==0).map((r)=>({mac:r.value.mac,is_wired:false,essid:'Open',ap_mac:currentAp(records.indexOf(r))})):[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 m.expire.mockImplementation(async(key:string)=>{const r=records.find(r=>r.key===key)!;expect(Date.now()).toBeGreaterThanOrEqual(r.value.expiresAt);expect(started.has(key)).toBe(false);started.set(key,Date.now());largestDelay=Math.max(largestDelay,Date.now()-r.value.expiresAt);pulses.set(currentAp(records.indexOf(r)),Date.now()+10000);r.value={...r.value,state:'revoked'};return 'revoked';});
 try{
  vi.setSystemTime(base);await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();
  // A fresh explicit consent after the base clock belongs to the next period.
  const fresh=records[99];fresh.value={...fresh.value,authorizedAt:base+60000,expiresAt:nextWorkSessionBoundary(base+60000,fresh.value.mac)};
  for(let time=base+60000;time<=base+25*60000;time+=5000){vi.setSystemTime(time);const prior=m.expire.mock.calls.length;await runCampaignSessionTick();expect(m.expire.mock.calls.length-prior).toBeLessThanOrEqual(4);for(const r of records)if(r.value.expiresAt>time)expect(r.value.state).toBe('active');}
  expect(started.size).toBe(99);expect(started.has(fresh.key)).toBe(false);expect(largestDelay).toBeLessThan(180000);
 }finally{vi.useRealTimers();vi.unstubAllEnvs();}
});

it('migrates only currently associated legacy grants instead of probing absent MACs across the fleet',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');
 const {nextWorkSessionBoundary}=await import('@/lib/network/campaign-session-policy');
 const records=Array.from({length:100},(_,i)=>{const mac=`02:0a:00:00:00:${i.toString(16).padStart(2,'0')}`,expiresAt=nextWorkSessionBoundary(Date.now());return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac,state:'active',authorizedAt:Date.now()-60000,expiresAt,nativeExpiresAt:expiresAt}}});
 m.policies=[{key:'campaignHotspot:sessionPolicy:c',value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1}}];
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:records);
 m.effective.mockResolvedValue([{id:'c',endTime:new Date(Date.now()+86400000)}]);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[{...records[99].value,is_wired:false,essid:'Open',ap_mac:session.apMac}]:[]}));
 try{await runCampaignSessionTick();expect(m.adopt).toHaveBeenCalledTimes(1);expect(m.adopt.mock.calls[0][0]).toBe(records[99].key);}
 finally{vi.unstubAllEnvs();}
});

it('drains a congested AP beyond 13:21 without expiring devices still waiting',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');
 const base=Date.parse('2026-11-10T06:00:00Z');vi.setSystemTime(base);
 const records=Array.from({length:35},(_,i)=>{const mac=`02:0b:00:00:00:${i.toString(16).padStart(2,'0')}`;return {key:'campaignHotspot:session:conn:s1:'+mac,value:{...session,mac,authorizedAt:base-3600000,expiresAt:base+86400000,nativeExpiresAt:base+86400000-60000,workResetAt:base,workResetQueueVersion:1,workResetNativeReady:true}};});
 m.policies=[{key:'campaignHotspot:sessionPolicy:c',value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1}}];
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:records);
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?records.map(r=>({...r.value,is_wired:false,essid:'Open',ap_mac:session.apMac})):[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 m.expire.mockImplementation(async(key:string)=>{const r=records.find(r=>r.key===key)!;r.value={...r.value,state:'revoked'};return 'revoked';});
 try{
  for(let minute=0;minute<35;minute++){
   vi.setSystemTime(base+minute*60000);const before=m.expire.mock.calls.length;await runCampaignSessionTick();expect(m.expire.mock.calls.length-before).toBe(1);
   for(const r of records.filter(r=>r.value.state==='active'))expect(r.value.expiresAt).toBeGreaterThan(Date.now());
   if(minute===22)expect(records.filter(r=>r.value.state==='active').length).toBe(12);
  }
  expect(m.expire).toHaveBeenCalledTimes(35);expect(records.every(r=>r.value.state==='revoked')).toBe(true);
 }finally{vi.useRealTimers();vi.unstubAllEnvs();}
});

it('starts migration proof at the current reported AP instead of a stale ledger AP',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');
 const target='02:09:08:07:06:05',value={...session,authorizedAt:Date.now()-60000,expiresAt:Date.now()+3600000,nativeExpiresAt:Date.now()+3600000,workResetAt:Date.now()+3600000,workResetNativeReady:true};
 m.policies=[{key:'campaignHotspot:sessionPolicy:c',value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1}}];
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value}]);
 m.effective.mockResolvedValue([{id:'c',endTime:new Date(Date.now()+86400000)}]);m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[{...value,is_wired:false,essid:'Open',ap_mac:target}]:[]}));
 m.adopt.mockImplementation(async(_key:any,_scope:any,_client:any,_end:any,read:any)=>{await read();return 'adopted';});
 try{await runCampaignSessionTick();expect(m.assoc).toHaveBeenCalledWith(expect.anything(),'conn',expect.objectContaining({mac:session.mac,apMac:target}),'w1',undefined,true,false);}finally{vi.unstubAllEnvs();}
});

it('pauses due reset turns and preserves Internet when the Portal origin is unavailable',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');
 const value={...session,expiresAt:Date.now()+86400000,nativeExpiresAt:Date.now()+86340000,workResetAt:Date.now()-3600000,workResetQueueVersion:1,workResetNativeReady:true};
 m.policies=[{key:'campaignHotspot:sessionPolicy:c',value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1}}];
 m.find.mockImplementation(async({where}:any)=>where.key.startsWith==='campaignHotspot:sessionPolicy:'?m.policies:[{key:'campaignHotspot:session:conn:s1:'+session.mac,value}]);m.health.mockRejectedValueOnce(Error('Portal offline'));
 try{await runCampaignSessionTick();expect(m.expire).not.toHaveBeenCalled();expect(m.set.mock.calls.some(c=>c[0]==='campaign-session:status'&&JSON.parse(c[1]).resetPaused===true)).toBe(true);expect(value.expiresAt).toBeGreaterThan(Date.now());}finally{vi.unstubAllEnvs();}
});
it('classifies foreign connection scope separately without deleting or granting old records',async()=>{
 m.resolve.mockResolvedValue({id:'other'});await runCampaignSessionTick();
 const status=JSON.parse(m.set.mock.calls.find(c=>c[0]==='campaign-session:status')![1]);
 expect(status).toMatchObject({blocked:0,legacyBlocked:1,failed:0,status:'needs-attention'});expect(m.release).not.toHaveBeenCalled();expect(m.expire).not.toHaveBeenCalled();
});
it('keeps current present ownership mismatches in blocked rather than legacy backlog',async()=>{
 m.owned.mockResolvedValue(null);m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[{mac:session.mac,is_wired:false,ap_mac:session.apMac}]:[{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]}));
 await runCampaignSessionTick();const status=JSON.parse(m.set.mock.calls.find(c=>c[0]==='campaign-session:status')![1]);
 expect(status).toMatchObject({blocked:1,legacyBlocked:0});
});
