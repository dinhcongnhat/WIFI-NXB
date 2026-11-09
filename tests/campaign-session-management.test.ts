import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({rows:new Map<string,any>(),campaign:vi.fn(),find:vi.fn(),owned:vi.fn(),request:vi.fn(),wlans:vi.fn(),effective:vi.fn(),upsert:vi.fn(),resolve:vi.fn(),set:vi.fn(),eval:vi.fn(),unauth:vi.fn(),kick:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{campaign:{findUnique:m.campaign},systemSetting:{findMany:m.find,findUnique:m.owned,upsert:m.upsert}}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set,eval:m.eval}}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:m.resolve}));
vi.mock('@/lib/network/campaign-hotspot',()=>({configuredHotspotSites:()=>['s1'],hotspotClient:()=>({siteRequest:m.request,unauthorizeGuest:m.unauth,kickClient:m.kick}),readHotspotWlans:m.wlans,effectiveHotspotCampaigns:m.effective,controllerRows:(r:any)=>r.data}));
import {queueCampaignDisconnect,resetCampaignWifi} from '@/lib/network/campaign-session-management';
const c={id:'c1',ssid:'Open',unifiSite:'s1',wlanConfId:'w1',active:true,startTime:new Date(Date.now()-60000),endTime:new Date(Date.now()+3600000),template:{publishedRevision:{id:'r'}}};
beforeEach(()=>{vi.resetAllMocks();m.rows.clear();process.env.CAMPAIGN_HOTSPOT_ENABLED='true';m.campaign.mockResolvedValue(c);m.resolve.mockResolvedValue({id:'conn'});m.effective.mockResolvedValue([c]);m.find.mockResolvedValue([]);m.set.mockResolvedValue('OK');m.eval.mockResolvedValue(1);
 m.wlans.mockResolvedValue([{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]);
 m.owned.mockImplementation(async({where}:any)=>where.key==='campaignHotspot:owned:conn:s1'?{value:{version:1,connectionId:'conn',site:'s1',wlans:[{wlanId:'w1',originalGuest:false}]}}:m.rows.get(where.key)||null);
 m.upsert.mockImplementation(async({where,create}:any)=>{m.rows.set(where.key,create);return create;});
 m.request.mockResolvedValue({data:[{mac:'aa:bb:cc:dd:ee:ff',ap_mac:'11:22:33:44:55:66',essid:'Open',is_wired:false,authorized:true},{mac:'bb:bb:cc:dd:ee:ff',ap_mac:'11:22:33:44:55:66',essid:'Password',is_wired:false,authorized:true}]});
});
it('queues only exact campaign wireless clients and performs no device writes',async()=>{expect(await queueCampaignDisconnect('c1')).toEqual({queued:1});expect(m.upsert).toHaveBeenCalledTimes(1);expect(m.upsert.mock.calls[0][0].create.value).toMatchObject({campaignId:'c1',mac:'aa:bb:cc:dd:ee:ff',expiresAt:0,state:'pending'});expect(m.request.mock.calls).toEqual([['stat/sta']]);});
it('rejects unowned, WPA, disabled, ambiguous and foreign-site campaigns',async()=>{
 m.wlans.mockResolvedValue([{_id:'w1',name:'Open',security:'wpapsk',enabled:true,is_guest:true}]);await expect(queueCampaignDisconnect('c1')).rejects.toThrow();
 m.wlans.mockResolvedValue([{_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true}]);m.owned.mockResolvedValue(null);await expect(queueCampaignDisconnect('c1')).rejects.toThrow();
 m.campaign.mockResolvedValue({...c,unifiSite:'other'});await expect(queueCampaignDisconnect('c1')).rejects.toThrow();expect(m.upsert).not.toHaveBeenCalled();
});
it('excludes an approved MAC from a campaign-wide disconnect',async()=>{
 const mac='aa:bb:cc:dd:ee:ff',key=`unifi:portal-exempt:conn:s1:${mac}`;
 m.rows.set(key,{key,value:{version:1,connectionId:'conn',site:'s1',mac,ownerName:'A',deviceName:'Laptop',enabled:true,approvedAt:1,approvedBy:'admin',createdAt:1,updatedAt:1}});
 expect(await queueCampaignDisconnect('c1')).toEqual({queued:0});expect(m.upsert).not.toHaveBeenCalled();
});
it('forced reset marks even exempt and previously revoked known campaign MACs for explicit login',async()=>{
 const mac='aa:bb:cc:dd:ee:ff',key=`unifi:portal-exempt:conn:s1:${mac}`;m.rows.set(key,{value:{version:1,connectionId:'conn',site:'s1',mac,ownerName:'A',deviceName:'Laptop',enabled:true,approvedAt:1,approvedBy:'admin',createdAt:1,updatedAt:1}});
 await queueCampaignDisconnect('c1',{forceReauth:true});expect(m.upsert.mock.calls.some(call=>call[0].create.value.resetRequired===true)).toBe(true);
});

it('queues a durable reset, revokes a reachable client immediately, and invalidates previous portal tokens',async()=>{
 const live={mac:'aa:bb:cc:dd:ee:ff',ap_mac:'11:22:33:44:55:66',essid:'Open',is_wired:false,authorized:true};
 m.find.mockImplementation(async({where}:any)=>Array.from(m.rows.values()).filter((row:any)=>row.key.startsWith(where.key.startsWith)));m.request.mockImplementation(async()=>({data:[live]}));m.unauth.mockImplementation(async()=>{live.authorized=false;return true;});m.kick.mockResolvedValue(true);
 expect(await resetCampaignWifi('c1')).toEqual({queued:1,revoked:1,waiting:0,skipped:0,failed:0,notQueued:0});expect(live.authorized).toBe(false);expect(m.rows.get('campaignHotspot:reset:c1').value.epoch).toEqual(expect.any(String));
});
it('targets a live client on this SSID even when its ledger still points to another campaign',async()=>{
 const mac='aa:bb:cc:dd:ee:ff',key=`campaignHotspot:session:conn:s1:${mac}`;m.rows.set(key,{key,value:{version:1,state:'active',campaignId:'previous',connectionId:'conn',site:'s1',wlanId:'previous',ssid:'Other',mac,apMac:'11:22:33:44:55:66',authorizedAt:1,expiresAt:Date.now()+60000}});
 expect(await queueCampaignDisconnect('c1',{forceReauth:true})).toMatchObject({queued:1,notQueued:0});expect(m.rows.get(key).value).toMatchObject({campaignId:'c1',ssid:'Open',resetRequired:true});
});

it('processes other clients when the middle MAC lease stays busy and reports unqueued targets honestly',async()=>{
 const aps='11:22:33:44:55:66';const macs=['02:00:00:00:00:01','02:00:00:00:00:02','02:00:00:00:00:03'];m.request.mockResolvedValue({data:macs.map(mac=>({mac,ap_mac:aps,essid:'Open',is_wired:false}))});
 m.set.mockImplementation(async(key:string)=>key.endsWith(macs[1])?null:'OK');
 expect(await queueCampaignDisconnect('c1',{forceReauth:true})).toEqual({queued:2,notQueued:1});expect(m.rows.has('campaignHotspot:session:conn:s1:'+macs[2])).toBe(true);
});
it('sweeps ordinary native grants once per durable work-session boundary across restarts',async()=>{
 const {resetWorkSessionCampaign}=await import('@/lib/network/campaign-session-management');
 const time=Date.now(),boundary=time-1000,policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:time-60000};m.rows.set('campaignHotspot:sessionPolicy:c1',{value:policy});
 expect(await resetWorkSessionCampaign('c1',policy,boundary)).toEqual({queued:1,notQueued:0});
 const writes=m.upsert.mock.calls.length;
 expect(await resetWorkSessionCampaign('c1',policy,boundary)).toEqual({queued:0,notQueued:0});expect(m.upsert.mock.calls.length).toBe(writes);
});
it('does not reset newly authenticated guests when recovering a missed boundary',async()=>{
 const boundary=Date.now()-30000,mac='aa:bb:cc:dd:ee:ff',key=`campaignHotspot:session:conn:s1:${mac}`;
 m.rows.set(key,{key,value:{version:1,state:'active',campaignId:'c1',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac,apMac:'11:22:33:44:55:66',authorizedAt:boundary+1000,expiresAt:Date.now()+600000}});
 m.find.mockResolvedValue([m.rows.get(key)]);
 expect(await queueCampaignDisconnect('c1',{workSessionBoundary:boundary})).toEqual({queued:0,notQueued:0});expect(m.upsert).not.toHaveBeenCalled();
});
it('keeps work-session sweeps retryable after partial lock failure while preserving exemptions',async()=>{
 const {resetWorkSessionCampaign}=await import('@/lib/network/campaign-session-management');
 const boundary=Date.now()-1000,policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.now()-60000};m.rows.set('campaignHotspot:sessionPolicy:c1',{value:policy});
 m.set.mockImplementation(async(key:string)=>key.endsWith('aa:bb:cc:dd:ee:ff')?null:'OK');
 expect(await resetWorkSessionCampaign('c1',policy,boundary)).toEqual({queued:0,notQueued:1});expect(m.rows.has('campaignHotspot:workSessionReset:c1')).toBe(false);
 m.set.mockResolvedValue('OK');expect(await resetWorkSessionCampaign('c1',policy,boundary)).toEqual({queued:1,notQueued:0});
});
it('adopts untracked native guests before the first boundary so their native grants can be capped',async()=>{
 const {resetWorkSessionCampaign}=await import('@/lib/network/campaign-session-management');
 const time=Date.now(),policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:time};m.rows.set('campaignHotspot:sessionPolicy:c1',{value:policy});
 expect(await resetWorkSessionCampaign('c1',policy,time-1000)).toEqual({queued:0,notQueued:0});
 const ledger=m.rows.get('campaignHotspot:session:conn:s1:aa:bb:cc:dd:ee:ff');
 expect(ledger?.value).toMatchObject({state:'active',campaignId:'c1',authorizedAt:time});expect(ledger?.value.expiresAt).toBeGreaterThan(time);
 expect(ledger?.value.nativeExpiresAt).toBeUndefined();
});
it('does not adopt or sweep disabled or inactive campaigns from a stale worker snapshot',async()=>{
 const {resetWorkSessionCampaign}=await import('@/lib/network/campaign-session-management');
 const policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.now()-60000};
 m.rows.set('campaignHotspot:sessionPolicy:c1',{value:{...policy,workSessionEnabled:false}});
 expect(await resetWorkSessionCampaign('c1',policy,Date.now()-1000)).toEqual({queued:0,notQueued:0});expect(m.request).not.toHaveBeenCalled();
 m.rows.set('campaignHotspot:sessionPolicy:c1',{value:policy});m.campaign.mockResolvedValue({...c,active:false});
 expect(await resetWorkSessionCampaign('c1',policy,Date.now()-1000)).toEqual({queued:0,notQueued:0});expect(m.request).not.toHaveBeenCalled();
});
it('keeps approved devices outside activation adoption and scheduled boundary resets',async()=>{
 const {resetWorkSessionCampaign}=await import('@/lib/network/campaign-session-management');const mac='aa:bb:cc:dd:ee:ff',key=`unifi:portal-exempt:conn:s1:${mac}`;
 m.rows.set(key,{value:{version:1,connectionId:'conn',site:'s1',mac,ownerName:'A',deviceName:'Laptop',enabled:true,approvedAt:1,approvedBy:'admin',createdAt:1,updatedAt:1}});
 const policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.now()-60000};m.rows.set('campaignHotspot:sessionPolicy:c1',{value:policy});
 expect(await resetWorkSessionCampaign('c1',policy,Date.now()-1000)).toEqual({queued:0,notQueued:0});
 expect(m.rows.has(`campaignHotspot:session:conn:s1:${mac}`)).toBe(false);
});
it('preserves a login completed against the newly published Reset epoch before its target lease',async()=>{
 const mac='aa:bb:cc:dd:ee:ff',key=`campaignHotspot:session:conn:s1:${mac}`;
 const write=m.upsert.getMockImplementation()!;
 m.upsert.mockImplementation(async(args:any)=>{const row=await write(args);if(args.where.key==='campaignHotspot:reset:c1')m.rows.set(key,{key,value:{version:1,state:'active',campaignId:'c1',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac,apMac:'11:22:33:44:55:66',authorizedAt:Date.now(),expiresAt:Date.now()+600000,authorizationResetEpoch:args.create.value.epoch}});return row;});
 expect(await queueCampaignDisconnect('c1',{forceReauth:true})).toEqual({queued:0,notQueued:0});expect(m.rows.get(key).value.state).toBe('active');
});

it('keeps the actual 13:00 boundary when an offline morning guest is queued by a late sweep',async()=>{
 const boundary=Date.parse('2026-11-08T06:00:00Z'),mac='aa:bb:cc:dd:ee:ff',key=`campaignHotspot:session:conn:s1:${mac}`;
 const old={version:1,state:'active',campaignId:'c1',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac,apMac:'11:22:33:44:55:66',authorizedAt:boundary-3600000,expiresAt:boundary};
 m.rows.set(key,{key,value:old});m.find.mockResolvedValue([m.rows.get(key)]);m.request.mockResolvedValue({data:[]});
 expect(await queueCampaignDisconnect('c1',{workSessionBoundary:boundary})).toEqual({queued:1,notQueued:0});expect(m.rows.get(key).value).toMatchObject({state:'pending',expiresAt:0,resetBoundaryAt:boundary});
});
it('does not zero all campaign ledgers at a scheduled base boundary when rolling mode is enabled',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');
 try{const {resetWorkSessionCampaign}=await import('@/lib/network/campaign-session-management');const policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1};m.rows.set('campaignHotspot:sessionPolicy:c1',{value:policy});expect(await resetWorkSessionCampaign('c1',policy,Date.now())).toEqual({queued:0,notQueued:0});expect(m.upsert).not.toHaveBeenCalled();expect(m.request).not.toHaveBeenCalled();}
 finally{vi.unstubAllEnvs();}
});

it('performs the nightly campaign-wide sweep with rolling enabled, preserving new-period consent and ignoring noon',async()=>{
 vi.useFakeTimers({toFake:['Date']});const night=Date.UTC(2026,10,9,17,59);vi.setSystemTime(night+60000);vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_STARTED_AT','2026-11-09T13:00:00Z');
 const policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1};const mac='aa:bb:cc:dd:ee:ff',key='campaignHotspot:session:conn:s1:'+mac;
 m.campaign.mockResolvedValue({...c,startTime:new Date(night-86400000),endTime:new Date(night+86400000)});m.effective.mockResolvedValue([{...c,startTime:new Date(night-86400000),endTime:new Date(night+86400000)}]);m.rows.set('campaignHotspot:sessionPolicy:c1',{value:policy});
 m.rows.set(key,{key,value:{version:1,state:'active',campaignId:'c1',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac,apMac:'11:22:33:44:55:66',authorizedAt:night-60000,expiresAt:night+86400000}});m.find.mockImplementation(async()=>[m.rows.get(key)]);
 try{const {resetWorkSessionCampaign}=await import('@/lib/network/campaign-session-management');expect(await resetWorkSessionCampaign('c1',policy,night)).toMatchObject({queued:1});expect(m.rows.get(key).value).toMatchObject({state:'pending',expiresAt:0,resetBoundaryAt:night});
 const writes=m.upsert.mock.calls.length;await resetWorkSessionCampaign('c1',policy,night);expect(m.upsert.mock.calls.length).toBe(writes);
 vi.setSystemTime(night+12*3600000);await resetWorkSessionCampaign('c1',policy,night+12*3600000);expect(m.upsert.mock.calls.length).toBe(writes);
 }finally{vi.useRealTimers();vi.unstubAllEnvs();}
});

it('preserves the per-MAC nightly reset intent when a partial campaign sweep is retried',async()=>{
 const boundary=Date.now()-60000;const mac='aa:bb:cc:dd:ee:ff',key='campaignHotspot:session:conn:s1:'+mac;
 await queueCampaignDisconnect('c1',{workSessionBoundary:boundary});const original=structuredClone(m.rows.get(key).value),writes=m.upsert.mock.calls.length;
 await queueCampaignDisconnect('c1',{workSessionBoundary:boundary});expect(m.upsert.mock.calls.length).toBe(writes);expect(m.rows.get(key).value).toEqual(original);
});
