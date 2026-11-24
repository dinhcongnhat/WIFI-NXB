import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({hints:vi.fn(),findMany:vi.fn(),findUnique:vi.fn(),upsert:vi.fn(),authorize:vi.fn(),unauthorize:vi.fn(),kick:vi.fn(),siteRequest:vi.fn(),snapshot:vi.fn(),rawGet:vi.fn(),campaigns:vi.fn(),resetEpoch:vi.fn(),exemption:vi.fn(),decrypt:vi.fn()}));
vi.mock('@/lib/network/unifi-association-hints',()=>({readAssociationHints:mocks.hints}));
vi.mock('@/lib/prisma',()=>({prisma:{networkConnection:{findMany:mocks.findMany},systemSetting:{findUnique:mocks.findUnique,upsert:mocks.upsert}}}));
vi.mock('../src/lib/network/secrets',()=>({decryptCredentials:mocks.decrypt}));
vi.mock('../src/lib/network/campaign-hotspot',()=>({
 configuredHotspotSites:()=>['default'],hotspotClient:()=>({siteRequest:mocks.siteRequest,authorizeGuest:mocks.authorize,unauthorizeGuest:mocks.unauthorize,kickClient:mocks.kick}),
 controllerRows:(r:any)=>{if(!Array.isArray(r?.data))throw Error('invalid');return r.data;},
 readHotspotWlans:async()=> (await mocks.siteRequest('rest/wlanconf')).data,
 effectiveHotspotCampaigns:mocks.campaigns,
}));
vi.mock('@/lib/mikrotik',()=>({MikrotikClient:class {rawGet=mocks.rawGet;}}));
vi.mock('@/lib/network/ap-ssh',()=>({readManagedApSnapshot:mocks.snapshot}));
vi.mock('../src/lib/network/campaign-reset-policy',()=>({campaignResetEpoch:mocks.resetEpoch,campaignResetKey:(id:string)=>'campaignHotspot:reset:'+id}));
vi.mock('../src/lib/network/unifi-exempt-store',()=>({readDeviceExemption:mocks.exemption}));
import {readCapportEvidence,capportState,readRouterLeases} from '../src/lib/network/capport';
const now=Date.UTC(2026,10,5,3),source='192.168.2.100',mac='02:11:22:33:44:55',apMac='02:aa:bb:cc:dd:ee';
let rows:Record<string,any[]>;let settings:Record<string,any>;let lease:any[];
const sessionKey='campaignHotspot:session:u1:default:'+mac;
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(now);vi.stubEnv('CAMPAIGN_HOTSPOT_ENABLED','true');vi.stubEnv('UNIFI_PORTAL_SERVER','192.168.1.253');vi.stubEnv('CAPPORT_DHCP_SERVER','');vi.clearAllMocks();
 mocks.findMany.mockImplementation(async({where}:any)=>[{id:where.provider==='UNIFI'?'u1':'r1',provider:where.provider,isDefault:true,baseUrl:where.provider==='UNIFI'?'https://192.168.1.253:11443':'https://192.168.0.1',username:'operator',encryptedCredentials:'stored',config:{site:'default'}}]);
 mocks.decrypt.mockReturnValue({password:'credential'});
 mocks.campaigns.mockResolvedValue([{id:'c1',active:true,ssid:'Guest',wlanConfId:'w1',startTime:new Date(now-100000),endTime:new Date(now+900000),template:{publishedRevision:{id:'rev1'}}}]);
 rows={
  'stat/sta':[{mac,ip:source,ap_mac:apMac,essid:'Guest',wlanconf_id:'w1',is_wired:false,last_seen:now/1000,authorized:true}],
  'stat/device':[{type:'uap',state:1,mac:apMac,ip:'192.168.0.10',vap_table:[{wlanconf_id:'w1',essid:'Guest',is_guest:true,bssid:'02:aa:bb:cc:dd:ef'}]}],
  'get/setting':[{key:'mgmt',x_ssh_username:'ssh-user',x_ssh_password:'ssh-password'},{key:'guest_access',portal_enabled:true,auth:'custom',custom_ip:'192.168.1.253'}],
  'rest/wlanconf':[{_id:'w1',ssid:'Guest',enabled:true,security:'open',is_guest:true}],
  'stat/guest':[{mac,expired:false,end:(now+240000)/1000}],
 };
 mocks.siteRequest.mockImplementation(async(path:string)=>({data:rows[path]}));
 settings={
  'campaignHotspot:owned:u1:default':{version:1,connectionId:'u1',site:'default',wlans:[{wlanId:'w1',originalGuest:false}]},
  ['unifi:ap-host:u1:default:'+apMac]:{version:1,sha256:'a'.repeat(64)},
  [sessionKey]:{version:1,connectionId:'u1',site:'default',campaignId:'c1',wlanId:'w1',ssid:'Guest',mac,apMac,state:'active',authorizedAt:now-10000,expiresAt:now+600000,nativeExpiresAt:now+300000,authorizationResetEpoch:''},
 };
 mocks.findUnique.mockImplementation(async({where:{key}}:any)=>settings[key]===undefined?null:{key,value:settings[key]});
 mocks.hints.mockResolvedValue([]);mocks.resetEpoch.mockResolvedValue('');mocks.exemption.mockResolvedValue(null);
 lease=[{'active-address':source,'active-mac-address':mac,status:'bound'}];mocks.rawGet.mockImplementation(async()=>lease);
 mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',is_guest:true,up:true,state:'RUN',sta_table:[{mac,ip:source,authorized:true}]}]});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
describe('CAPPORT fresh production evidence',()=>{
 it('never guesses the meeting-room AP for a brand-new arrival unknown to the controller and hint index',async()=>{
  // 17/11/2026: NXBST-2026 arrivals on other floors were probed on T11-2 and stayed pending.
  const roomAp='a4:f8:ff:32:b4:b7';
  rows['stat/sta']=[];rows['stat/guest']=[];delete settings[sessionKey];
  rows['rest/wlanconf']=[{_id:'w1',name:'WIFI PHÒNG HỌP',ssid:'WIFI PHÒNG HỌP',enabled:true,security:'open',is_guest:true},{_id:'w2',name:'NXBST-2026',ssid:'NXBST-2026',enabled:true,security:'open',is_guest:true}];
  rows['stat/device']=[{type:'uap',state:1,mac:roomAp,ip:'192.168.0.28',vap_table:[{wlanconf_id:'w1',essid:'WIFI PHÒNG HỌP',is_guest:true,bssid:'a6:f8:ff:12:b4:b9'}]}];
  settings['unifi:ap-host:u1:default:'+roomAp]={version:1,sha256:'a'.repeat(64)};
  mocks.hints.mockResolvedValue([]);
  await expect(readCapportEvidence(source)).rejects.toThrow();
  expect(mocks.snapshot).not.toHaveBeenCalled();
 });
 it('still refuses an arrival the meeting AP does not see',async()=>{
  const roomAp='a4:f8:ff:32:b4:b7';
  rows['stat/sta']=[];rows['stat/guest']=[];delete settings[sessionKey];
  rows['rest/wlanconf']=[{_id:'w1',name:'WIFI PHÒNG HỌP',ssid:'WIFI PHÒNG HỌP',enabled:true,security:'open',is_guest:true}];
  rows['stat/device']=[{type:'uap',state:1,mac:roomAp,ip:'192.168.0.28',vap_table:[]}];
  settings['unifi:ap-host:u1:default:'+roomAp]={version:1,sha256:'a'.repeat(64)};
  mocks.hints.mockResolvedValue([]);
  mocks.snapshot.mockResolvedValue({mac:roomAp,guestAuthorizedMacs:[],vap_table:[{wlanconf_id:'w1',essid:'WIFI PHÒNG HỌP',up:true,state:'RUN',sta_table:[]}]});
  await expect(readCapportEvidence(source)).rejects.toThrow();
 });
 it('shares one router DHCP table read across a burst of CAPPORT requests',async()=>{
  for(let i=0;i<5;i++)expect(capportState(await readCapportEvidence(source),now).captive).toBe(false);
  expect(mocks.rawGet).toHaveBeenCalledTimes(1);
  vi.setSystemTime(now+2001);await readCapportEvidence(source);
  expect(mocks.rawGet).toHaveBeenCalledTimes(2);
  // Concurrent callers share one in-flight read; a failure is not retained.
  vi.setSystemTime(now+5000);
  const load=vi.fn(async()=>lease);
  const shared=await Promise.all(Array.from({length:10},()=>readRouterLeases('r1',load)));
  expect(load).toHaveBeenCalledTimes(1);expect(shared.every(v=>v===lease)).toBe(true);
  vi.setSystemTime(now+8000);
  const failing=vi.fn().mockRejectedValueOnce(new Error('router busy')).mockResolvedValue(lease);
  await expect(readRouterLeases('r1',failing)).rejects.toThrow('router busy');
  await expect(readRouterLeases('r1',failing)).resolves.toBe(lease);
 });
 it('keeps repeated expired-session polling read-only without revoking, reconnecting or renewing',async()=>{
  settings[sessionKey].state='revoked';settings[sessionKey].expiresAt=now-1000;
  rows['stat/sta'][0].authorized=false;rows['stat/guest']=[];
  const before=JSON.stringify(settings);
  for(let poll=0;poll<3;poll++)expect(capportState(await readCapportEvidence(source),now).captive).toBe(true);
  expect(JSON.stringify(settings)).toBe(before);
  for(const mutation of [mocks.upsert,mocks.authorize,mocks.unauthorize,mocks.kick])expect(mutation).not.toHaveBeenCalled();
  expect(mocks.siteRequest.mock.calls.every(([,method])=>method===undefined||method==='GET')).toBe(true);
  expect(mocks.rawGet.mock.calls.every(([path])=>path==='/ip/dhcp-server/lease')).toBe(true);
 });
 it('advertises a verified post-reset guest immediately even when the AP inspection is unavailable',async()=>{
  rows['stat/sta'][0].authorized=false;rows['stat/guest']=[];Object.assign(settings[sessionKey],{state:'revoked',expiresAt:now-1000});
  mocks.snapshot.mockRejectedValue(Error('AP observation deadline exceeded'));
  expect(capportState(await readCapportEvidence(source),now)).toMatchObject({captive:true,'user-portal-url':expect.stringContaining('/portal?')});
  expect(mocks.snapshot).not.toHaveBeenCalled();
 });
 it.each(['lease','wired','wlan','unowned','duplicate-ip','pin','reset-race','ledger-race'])('keeps every identity and reset fence on immediate captive discovery: %s',async kind=>{
  rows['stat/sta'][0].authorized=false;rows['stat/guest']=[];Object.assign(settings[sessionKey],{state:'revoked',expiresAt:now-1000});
  if(kind==='lease')lease[0]['active-mac-address']='02:ff:ff:ff:ff:ff';
  if(kind==='wired')rows['stat/sta'][0].is_wired=true;
  if(kind==='wlan')rows['stat/sta'][0].wlanconf_id='other';
  if(kind==='unowned')delete settings['campaignHotspot:owned:u1:default'];
  if(kind==='duplicate-ip')rows['stat/sta'].push({...rows['stat/sta'][0],mac:'02:ff:ff:ff:ff:ff'});
  if(kind==='pin')delete settings['unifi:ap-host:u1:default:'+apMac];
  if(kind==='reset-race')mocks.resetEpoch.mockResolvedValueOnce('').mockResolvedValueOnce('new-reset');
  if(kind==='ledger-race'){let reads=0;const prior=mocks.findUnique.getMockImplementation()!;mocks.findUnique.mockImplementation(async(arg:any)=>arg.where.key===sessionKey&&++reads>1?{key:sessionKey,value:{...settings[sessionKey],state:'active'}}:prior(arg));}
  await expect(readCapportEvidence(source)).rejects.toThrow();expect(mocks.snapshot).not.toHaveBeenCalled();
 });
 it('waits for a valid 3.5-second AP proof before reporting Internet instead of timing it out at three seconds',async()=>{
  vi.useRealTimers();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);
  const dump={mac:apMac,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',up:true,state:'RUN',sta_table:[{mac,ip:source,authorized:true}]}]};
  mocks.snapshot.mockImplementation((input:any)=>new Promise((resolve,reject)=>setTimeout(()=>input.deadlineMs>=3500?resolve(dump):reject(Error('AP observation deadline exceeded')),Math.min(input.deadlineMs,3500))));
  await expect(readCapportEvidence(source).then(e=>capportState(e,now))).resolves.toMatchObject({captive:false});
 },8000);
 it.each([undefined,null,'','0.0.0.0'])('discovers a bound arrival before the AP cache learns its IP (%s), with fresh MAC/WLAN radio proof',async ip=>{
  rows['stat/sta']=[];rows['stat/guest']=[];delete settings[sessionKey];
  mocks.hints.mockResolvedValue([{mac,apMac,ssid:'Guest',wlanId:'w1',observedAt:now}]);
  mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[],vap_table:[{wlanconf_id:'w1',essid:'Guest',up:true,state:'RUN',sta_table:[{mac,ip,authorized:false}]}]});
  expect(capportState(await readCapportEvidence(source),now)).toMatchObject({captive:true});expect(mocks.snapshot).toHaveBeenCalled();
 });
 it('uses bound DHCP for a Controller row awaiting its IP, but still checks radio, native grant and the reset epoch',async()=>{
  delete rows['stat/sta'][0].ip;
  mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',up:true,state:'RUN',sta_table:[{mac,authorized:true}]}]});
  expect(capportState(await readCapportEvidence(source),now)).toMatchObject({captive:false});expect(mocks.snapshot).toHaveBeenCalled();
 });
 it('reads only this client and bounds deadline by actual native guest end',async()=>{const e=await readCapportEvidence(source);expect(capportState(e,now)).toMatchObject({captive:false,'seconds-remaining':240});expect(mocks.rawGet).toHaveBeenCalledWith('/ip/dhcp-server/lease');expect(mocks.snapshot).toHaveBeenCalledTimes(1);expect(mocks.siteRequest.mock.calls.map(([path])=>path).sort()).toEqual(['get/setting','rest/wlanconf','stat/device','stat/guest','stat/sta']);});
 it('allows a verified, unregistered station to discover its portal without granting',async()=>{delete settings[sessionKey];rows['stat/sta'][0].authorized=false;rows['stat/guest']=[];mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',is_guest:true,up:true,state:'RUN',sta_table:[{mac,ip:source,authorized:false}]}]});expect(capportState(await readCapportEvidence(source),now).captive).toBe(true);});
 it('requires an existing pinned AP and never enrolls a new host key',async()=>{delete settings['unifi:ap-host:u1:default:'+apMac];await expect(readCapportEvidence(source)).rejects.toThrow();expect(mocks.snapshot).not.toHaveBeenCalled();});
 it('rejects infrastructure addresses even if controller also reports a client at that IP',async()=>{rows['stat/device'][0].ip=source;await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('rejects duplicate source IP, unconfirmed stale station evidence and a mismatched lease',async()=>{rows['stat/sta'].push({...rows['stat/sta'][0],mac:'02:ff:ff:ff:ff:ff'});await expect(readCapportEvidence(source)).rejects.toThrow();rows['stat/sta'].pop();rows['stat/sta'][0].last_seen-=121;mocks.snapshot.mockRejectedValueOnce(Error('AP offline'));await expect(readCapportEvidence(source)).rejects.toThrow();rows['stat/sta'][0].last_seen=now/1000;lease[0]['active-mac-address']='02:ff:ff:ff:ff:ff';await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('rejects a reservation that is not actively bound to the source client',async()=>{lease[0].status='waiting';await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('rejects another WLAN or an unowned campaign WLAN',async()=>{rows['stat/sta'][0].wlanconf_id='other';await expect(readCapportEvidence(source)).rejects.toThrow();rows['stat/sta'][0].wlanconf_id='w1';delete settings['campaignHotspot:owned:u1:default'];await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('requires fresh AP evidence of the same IP, MAC and guest WLAN',async()=>{mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',is_guest:true,up:true,state:'RUN',sta_table:[{mac,ip:'192.168.2.101',authorized:true}]}]});await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('does not report uncaptive from stale controller authorization when AP has revoked',async()=>{mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',is_guest:true,up:true,state:'RUN',sta_table:[{mac,ip:source,authorized:false}]}]});expect(capportState(await readCapportEvidence(source),now).captive).toBe(true);});
 it('reports captive when native grant expired and never creates one',async()=>{rows['stat/guest'][0].expired=true;expect(capportState(await readCapportEvidence(source),now).captive).toBe(true);});
 it('does not use another client native grant to prove authorization',async()=>{rows['stat/guest'][0].mac='02:ff:ff:ff:ff:ff';expect(capportState(await readCapportEvidence(source),now).captive).toBe(true);});
 it('rejects an AP snapshot for another AP or client',async()=>{mocks.snapshot.mockResolvedValue({mac:'02:ff:ff:ff:ff:ff',vap_table:[]});await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('rejects controller failure instead of reusing previously successful evidence',async()=>{expect(capportState(await readCapportEvidence(source),now).captive).toBe(false);mocks.siteRequest.mockRejectedValueOnce(Error('offline'));await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('requires persisted connections and never imports a legacy default',async()=>{mocks.findMany.mockResolvedValue([]);await expect(readCapportEvidence(source)).rejects.toThrow();expect(mocks.decrypt).not.toHaveBeenCalled();});
 it('rejects reset or ledger changes during network evidence collection',async()=>{mocks.resetEpoch.mockResolvedValueOnce('').mockResolvedValueOnce('changed');await expect(readCapportEvidence(source)).rejects.toThrow();});
 it('treats current exemptions as configuration and still requires actual native/AP authorization',async()=>{mocks.exemption.mockResolvedValue({enabled:true});settings[sessionKey].accessMode='exempt';delete settings[sessionKey].nativeExpiresAt;expect(capportState(await readCapportEvidence(source),now).captive).toBe(false);rows['stat/sta'][0].authorized=false;expect(capportState(await readCapportEvidence(source),now).captive).toBe(true);});
});
it('reports captive if station and controller flags are authorized but AP forwarding does not allow this MAC',async()=>{
 mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[],vap_table:[{wlanconf_id:'w1',essid:'Guest',is_guest:true,up:true,state:'RUN',sta_table:[{mac,ip:source,authorized:true}]}]});
 expect(capportState(await readCapportEvidence(source),now).captive).toBe(true);
});
it('returns only captive discovery for a bound known revoked MAC when controller drops its station after expiry',async()=>{
 rows['stat/sta']=[];rows['stat/guest']=[];Object.assign(settings[sessionKey],{state:'revoked',expiresAt:now-1000,revokedAt:now-500});
 const state=capportState(await readCapportEvidence(source),now);expect(state).toEqual({captive:true,'user-portal-url':expect.stringContaining('https://wifi.nxbctqg.net/portal?mac=02%3A11%3A22%3A33%3A44%3A55')});expect(mocks.snapshot).not.toHaveBeenCalled();
});
it.each(['active','exempt','new-native','no-session','unowned','wrong-campaign','wrong-lease','changed-ledger'])('never infers a fallback Portal for unsafe missing-station evidence: %s',async kind=>{
 rows['stat/sta']=[];rows['stat/guest']=[];Object.assign(settings[sessionKey],{state:'revoked',expiresAt:now-1000});
 if(kind==='active')settings[sessionKey].state='active';if(kind==='exempt')mocks.exemption.mockResolvedValue({enabled:true});if(kind==='new-native')rows['stat/guest']=[{mac,expired:false}];if(kind==='no-session')delete settings[sessionKey];if(kind==='unowned')delete settings['campaignHotspot:owned:u1:default'];if(kind==='wrong-campaign')settings[sessionKey].campaignId='other';if(kind==='wrong-lease')lease[0].status='waiting';
 if(kind==='changed-ledger'){let reads=0;const previous=mocks.findUnique.getMockImplementation()!;mocks.findUnique.mockImplementation(async(arg:any)=>{if(arg.where.key===sessionKey&&++reads>1)return {key:sessionKey,value:{...settings[sessionKey],state:'active'}};return previous(arg);});}
 await expect(readCapportEvidence(source)).rejects.toThrow();
});

it.each([true,false])('discovers a hidden client from actual AP proof, ignoring a historical ledger AP (old ledger: %s)',async historical=>{
 rows['stat/sta']=[];rows['stat/guest']=[];
 const next='02:aa:bb:cc:dd:88';rows['stat/device'].push({...rows['stat/device'][0],mac:next,ip:'192.168.0.11'});settings['unifi:ap-host:u1:default:'+next]={version:1,sha256:'b'.repeat(64)};
 if(historical)Object.assign(settings[sessionKey],{state:'revoked',expiresAt:0});else delete settings[sessionKey];
 mocks.hints.mockResolvedValue([{mac,apMac:next,ssid:'Guest',wlanId:'w1',observedAt:now}]);
 mocks.snapshot.mockImplementation(async(input:any)=>({mac:input.apMac,guestAuthorizedMacs:[],vap_table:[{wlanconf_id:'w1',essid:'Guest',up:true,state:'RUN',sta_table:input.apMac===next?[{mac,ip:source,authorized:false}]:[]}]}));
 const state=capportState(await readCapportEvidence(source),now);expect(state.captive).toBe(true);expect(new URL(state['user-portal-url']).searchParams.get('apMac')).toBe(next);expect(state['seconds-remaining']).toBeUndefined();
});
it.each(['no-radio','wrong-ip','foreign-wlan','unowned','ambiguous-scope','no-pin'])('never trusts a fleet location hint without all fresh identity fences: %s',async kind=>{
 rows['stat/sta']=[];rows['stat/guest']=[];delete settings[sessionKey];
 mocks.hints.mockResolvedValue([{mac,apMac,ssid:'Guest',wlanId:'w1',observedAt:now}]);
 if(kind==='no-radio')mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[],vap_table:[]});
 if(kind==='wrong-ip')mocks.snapshot.mockResolvedValue({mac:apMac,guestAuthorizedMacs:[],vap_table:[{wlanconf_id:'w1',essid:'Guest',up:true,state:'RUN',sta_table:[{mac,ip:'192.168.2.101',authorized:false}]}]});
 if(kind==='foreign-wlan')mocks.hints.mockResolvedValue([{mac,apMac,ssid:'Guest',wlanId:'other',observedAt:now}]);
 if(kind==='unowned')delete settings['campaignHotspot:owned:u1:default'];
 if(kind==='ambiguous-scope')mocks.hints.mockResolvedValue([{mac,apMac,ssid:'Guest',wlanId:'w1',observedAt:now},{mac,apMac,ssid:'Other',wlanId:'w2',observedAt:now}]);
 if(kind==='no-pin')delete settings['unifi:ap-host:u1:default:'+apMac];
 await expect(readCapportEvidence(source)).rejects.toThrow();
});
it('replaces a stale Controller AP only after the new AP independently attests the same DHCP client',async()=>{
 const next='02:aa:bb:cc:dd:88';rows['stat/device'].push({...rows['stat/device'][0],mac:next,ip:'192.168.0.11'});
 settings['unifi:ap-host:u1:default:'+next]={version:1,sha256:'b'.repeat(64)};
 mocks.hints.mockResolvedValue([{mac,apMac:next,ssid:'Guest',wlanId:'w1',observedAt:now}]);
 mocks.snapshot.mockImplementation(async(input:any)=>({mac:input.apMac,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',up:true,state:'RUN',sta_table:input.apMac===next?[{mac,ip:source,authorized:true}]:[]}]}));
 const evidence=await readCapportEvidence(source);expect(evidence.scope.apMac).toBe(next);expect(capportState(evidence,now).captive).toBe(false);
});
it('identifies a newly bound arrival awaiting its first Controller/AP observation as retryable discovery',async()=>{
 rows['stat/sta']=[];rows['stat/guest']=[];delete settings[sessionKey];
 await expect(readCapportEvidence(source)).rejects.toMatchObject({status:409});
 expect(mocks.snapshot).not.toHaveBeenCalled();
});
it('uses fresh pinned AP and bound DHCP proof when an idle client has an old Controller last_seen',async()=>{
 rows['stat/sta'][0].last_seen-=180;rows['stat/sta'][0].authorized=false;rows['stat/guest']=[];delete settings[sessionKey];
 const state=capportState(await readCapportEvidence(source),now);expect(state.captive).toBe(true);expect(new URL(state['user-portal-url']).searchParams.get('mac')).toBe(mac);
});
it.each(['old-ap-timeout','old-ap-offline'])('discovers the freshly attested roaming AP when Controller still points at an unavailable AP: %s',async kind=>{
 const next='02:aa:bb:cc:dd:88';rows['stat/device'].push({...rows['stat/device'][0],mac:next,ip:'192.168.0.11'});settings['unifi:ap-host:u1:default:'+next]={version:1,sha256:'b'.repeat(64)};
 if(kind==='old-ap-offline')rows['stat/device'][0].state=0;
 mocks.hints.mockResolvedValue([{mac,apMac:next,ssid:'Guest',wlanId:'w1',observedAt:now}]);
 mocks.snapshot.mockImplementation(async(input:any)=>{if(input.apMac===apMac)throw Error('AP observation deadline exceeded');return {mac:next,guestAuthorizedMacs:[mac],vap_table:[{wlanconf_id:'w1',essid:'Guest',up:true,state:'RUN',sta_table:[{mac,ip:source,authorized:true}]}]};});
 const result=await readCapportEvidence(source);expect(result.scope.apMac).toBe(next);expect(capportState(result,now).captive).toBe(false);
});
