import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({sites:['s1'],find:vi.fn(),owned:vi.fn(),resolve:vi.fn(),request:vi.fn(),resume:vi.fn(),recover:vi.fn(),adopt:vi.fn(),assoc:vi.fn(),effective:vi.fn(),set:vi.fn(),observe:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findMany:m.find,findUnique:m.owned}}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set}}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:m.resolve}));
vi.mock('@/lib/network/campaign-hotspot',()=>({configuredHotspotSites:()=>m.sites,hotspotClient:(_c:any,site:string)=>({siteRequest:(path:string)=>m.request(path,site)}),controllerRows:(r:any)=>r.data,effectiveHotspotCampaigns:m.effective,readHotspotWlans:async()=> (await m.request('rest/wlanconf')).data}));
vi.mock('@/lib/network/campaign-sessions',async original=>({...await original<any>(),adoptRollingWorkSession:m.adopt}));
vi.mock('@/lib/network/portal-recovery',()=>({recoverPendingPortalGrant:m.recover,observePortalDiscovery:vi.fn()}));
vi.mock('@/lib/network/campaign-session-roaming',()=>({resumeTimedGuest:m.resume}));
vi.mock('@/lib/network/unifi-portal-association',()=>({readUnifiPortalAssociation:m.assoc}));
vi.mock('@/lib/network/roaming-ap-observer',async importOriginal=>({...await importOriginal<any>(),observeRoamingAps:m.observe}));
import {runCampaignRoamingTick} from '@/lib/network/campaign-roaming-worker';
const prior={version:1,state:'active',campaignId:'c',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac:'aa:bb:cc:dd:ee:ff',apMac:'11:22:33:44:55:66',authorizedAt:Date.now()-1000,expiresAt:Date.now()+600000};
let station:any,wlan:any;
beforeEach(()=>{
 vi.resetAllMocks();m.observe.mockResolvedValue({stations:[],read:0,failed:0});m.sites=['s1'];process.env.CAMPAIGN_HOTSPOT_ENABLED='true';process.env.APP_SERVER_MODE='backend';m.resolve.mockResolvedValue({id:'conn'});m.resume.mockResolvedValue('authorized');
 station={mac:prior.mac,essid:'Open',is_wired:false,is_guest:true,ap_mac:'22:33:44:55:66:88',wlanconf_id:'w1',authorized:false};wlan={_id:'w1',name:'Open',security:'open',enabled:true,is_guest:true};
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[station]:[wlan]}));m.owned.mockResolvedValue({value:{version:1,connectionId:'conn',site:'s1',wlans:[{wlanId:'w1',originalGuest:false}]}});
 m.find.mockResolvedValue([{key:'campaignHotspot:session:conn:s1:'+prior.mac,value:prior}]);m.effective.mockResolvedValue([{id:'c',ssid:'Open',unifiSite:'s1',wlanConfId:'w1',active:true,startTime:new Date(Date.now()-1000),endTime:new Date(Date.now()+600000),template:{publishedRevision:{id:'r'}}}]);
});
it('reconciles a live AP move from the stored MAC ledger before the device opens a portal',async()=>{await runCampaignRoamingTick();expect(m.resume).toHaveBeenCalledWith(expect.objectContaining({mac:prior.mac,apMac:station.ap_mac,campaignId:'c'}),expect.anything(),expect.any(Date),expect.any(Function));expect(m.set.mock.calls.some(c=>c[0]==='campaign-roaming:status'&&JSON.parse(c[1]).restored===1)).toBe(true);});
it('audits unchanged controller-authorized clients through AP enforcement instead of skipping stale allow-sets',async()=>{station.ap_mac=prior.apMac;station.authorized=true;m.resume.mockImplementation(async(_scope:any,_client:any,_end:any,read:any)=>{await read(true);return 'authorized';});m.assoc.mockResolvedValue({...station,authorized:false});await runCampaignRoamingTick();expect(m.resume).toHaveBeenCalledTimes(1);expect(m.assoc).toHaveBeenCalledWith(expect.anything(),'conn',expect.objectContaining({mac:prior.mac,apMac:prior.apMac}),'w1',undefined,true);});
it.each([{expiresAt:1},{resetRequired:true},{state:'revoked'},{state:'waiting'},{state:'pending'},{accessMode:'exempt'},{campaignId:'other'},{wlanId:'other'}])('does not resume reset/expired/foreign sessions %j',async patch=>{m.find.mockResolvedValue([{key:'campaignHotspot:session:conn:s1:'+prior.mac,value:{...prior,...patch}}]);await runCampaignRoamingTick();expect(m.resume).not.toHaveBeenCalled();});
it('does not grant unowned/WPA/wired stations or a client with no ledger',async()=>{for(const patch of [{security:'wpapsk'},{is_guest:false},{enabled:false}]){Object.assign(wlan,patch);await runCampaignRoamingTick();expect(m.resume).not.toHaveBeenCalled();Object.assign(wlan,{security:'open',is_guest:true,enabled:true});}station.is_wired=true;await runCampaignRoamingTick();expect(m.resume).not.toHaveBeenCalled();station.is_wired=false;m.find.mockResolvedValue([]);await runCampaignRoamingTick();expect(m.resume).not.toHaveBeenCalled();});
it('handles a temporary MAC lock as pending without touching expiry or forcing logout',async()=>{m.resume.mockRejectedValue({status:409});await runCampaignRoamingTick();expect(m.set.mock.calls.some(c=>c[0]==='campaign-roaming:status'&&JSON.parse(c[1]).pending===1&&JSON.parse(c[1]).failed===0)).toBe(true);});
it('does nothing when campaign hotspot is disabled',async()=>{process.env.CAMPAIGN_HOTSPOT_ENABLED='false';await runCampaignRoamingTick();expect(m.resolve).not.toHaveBeenCalled();});

it('rotates the bounded reconciliation queue independently for each site',async()=>{
 m.sites=['s1','s2'];
 const stations=Array.from({length:24},(_,i)=>({...station,mac:'aa:bb:cc:dd:ee:'+i.toString(16).padStart(2,'0')}));
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?stations:[wlan]}));
 m.find.mockResolvedValue(m.sites.flatMap(site=>stations.map(s=>({key:'campaignHotspot:session:conn:'+site+':'+s.mac,value:{...prior,mac:s.mac,site,campaignId:'c-'+site}}))));
 m.owned.mockImplementation(async({where}:any)=>{const site=where.key.split(':').at(-1);return {value:{version:1,connectionId:'conn',site,wlans:[{wlanId:'w1',originalGuest:false}]}};});
 m.effective.mockResolvedValue(m.sites.map(site=>({id:'c-'+site,ssid:'Open',unifiSite:site,wlanConfId:'w1',active:true,startTime:new Date(Date.now()-1000),endTime:new Date(Date.now()+600000),template:{publishedRevision:{id:'r'}}})));
 await runCampaignRoamingTick();await runCampaignRoamingTick();
 for(const site of m.sites)expect(new Set(m.resume.mock.calls.filter(c=>c[0].site===site).map(c=>c[0].mac)).size).toBe(24);
});

it('bounds and rotates healthy-association audits while always prioritizing an actual AP move',async()=>{
 const stable=Array.from({length:17},(_,i)=>({...station,mac:'aa:bb:cc:dd:ef:'+i.toString(16).padStart(2,'0'),ap_mac:prior.apMac,authorized:true}));
 const urgent={...station,mac:'aa:bb:cc:dd:ff:01'};
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[...stable,urgent]:[wlan]}));
 m.find.mockResolvedValue([...stable,urgent].map(s=>({key:'campaignHotspot:session:conn:s1:'+s.mac,value:{...prior,mac:s.mac}})));
 const seen=new Set<string>();for(let i=0;i<3;i++){m.resume.mockClear();await runCampaignRoamingTick();expect(m.resume.mock.calls.some(c=>c[0].mac===urgent.mac)).toBe(true);expect(m.resume.mock.calls.length).toBeLessThanOrEqual(9);for(const c of m.resume.mock.calls)if(c[0].mac!==urgent.mac)seen.add(c[0].mac);}
 expect(seen.size).toBe(17);
});

it('recovers a verified AP arrival missing from the Controller station list without creating new consent',async()=>{m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[]:[wlan]}));m.observe.mockResolvedValue({stations:[{...station,apControlVerified:true}],read:1,failed:0});await runCampaignRoamingTick();expect(m.resume).toHaveBeenCalledWith(expect.objectContaining({mac:prior.mac,apMac:station.ap_mac}),expect.anything(),expect.any(Date),expect.any(Function));m.find.mockResolvedValue([]);m.resume.mockClear();await runCampaignRoamingTick();expect(m.resume).not.toHaveBeenCalled()});
it('uses a fresh AP observation over a stale same-WLAN Controller AP',async()=>{const moved={...station,ap_mac:'22:33:44:55:66:99',apControlVerified:true};m.observe.mockResolvedValue({stations:[moved],read:1,failed:0});await runCampaignRoamingTick();expect(m.resume.mock.calls[0][0].apMac).toBe(moved.ap_mac)});
it('does not override a wired or different-WLAN Controller observation',async()=>{m.observe.mockResolvedValue({stations:[{...station,apControlVerified:true}],read:1,failed:0});for(const patch of [{is_wired:true},{wlanconf_id:'foreign'},{essid:'Other'}]){m.resume.mockClear();Object.assign(station,{is_wired:false,wlanconf_id:'w1',essid:'Open'},patch);await runCampaignRoamingTick();expect(m.resume).not.toHaveBeenCalled()}});
it('refuses ambiguous simultaneous AP observations for one MAC',async()=>{m.observe.mockResolvedValue({stations:[{...station,apControlVerified:true},{...station,ap_mac:prior.apMac,apControlVerified:true}],read:2,failed:0});await runCampaignRoamingTick();expect(m.resume).not.toHaveBeenCalled()});

afterEach(()=>vi.unstubAllEnvs());
it('retries accepted pending authorization in the continuous worker after the browser closes',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');
 const accepted={...prior,state:'pending',authorizationPendingUntil:Date.now()-60000,authorizationResetEpoch:'accepted-epoch'};
 m.find.mockResolvedValue([{key:'campaignHotspot:session:conn:s1:'+prior.mac,value:accepted}]);
 await runCampaignRoamingTick();expect(m.recover).toHaveBeenCalledWith(expect.objectContaining({authorizationPendingUntil:accepted.authorizationPendingUntil}),expect.anything(),expect.any(Date),expect.any(Function));expect(m.resume).not.toHaveBeenCalled();
});

it('renews queue access using verified radio presence even if Controller station rows lag',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/sta'?[]:[wlan]}));m.observe.mockResolvedValue({stations:[{...station,apControlVerified:true}],read:1,failed:0});
 await runCampaignRoamingTick();expect(m.adopt).toHaveBeenCalledTimes(1);expect(m.resume).toHaveBeenCalled();
});
