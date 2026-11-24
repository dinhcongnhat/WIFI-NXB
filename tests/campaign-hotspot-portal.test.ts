import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {resetSharedCaches} from '@/lib/network/shared-cache-registry';
import { NextRequest } from 'next/server';
const m = vi.hoisted(()=>({
  hints:vi.fn(), callbackSsid:vi.fn(), apRead:vi.fn(), resolve:vi.fn(), request:vi.fn(), authorize:vi.fn(), watched:vi.fn(), lockSet:vi.fn(), lockEval:vi.fn(),
  db:{$transaction:vi.fn(),portalGrantAttempt:{upsert:vi.fn(),findUnique:vi.fn(),updateMany:vi.fn()},systemSetting:{findUnique:vi.fn(),upsert:vi.fn()},campaign:{findMany:vi.fn(),findFirst:vi.fn(),findUnique:vi.fn()},attendanceSession:{findMany:vi.fn()},attendanceRegistration:{findFirst:vi.fn()},template:{findFirst:vi.fn(),findUnique:vi.fn()},wifiUser:{upsert:vi.fn()},log:{create:vi.fn(),upsert:vi.fn()}}
}));
vi.mock('@/lib/network/unifi-callback-context',()=>({resolveCallbackSsid:m.callbackSsid}));
vi.mock('@/lib/network/unifi-association-hints',()=>({readAssociationHints:m.hints}));
vi.mock('@/lib/network/ap-ssh',()=>({readManagedApSnapshot:m.apRead}));
vi.mock('@/lib/prisma',()=>({prisma:m.db}));
vi.mock('@/lib/redis',()=>({isVideoWatched:m.watched,redis:{set:m.lockSet,eval:m.lockEval}}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:m.resolve}));
vi.mock('@/lib/network/portal-grant-worker',()=>({wakePortalGrantWorker:vi.fn()}));
vi.mock('@/lib/unifi',()=>({UnifiClient:class {login=async()=>({});siteRequest=m.request;authorizeGuest=m.authorize;}}));
import { GET as callback } from '@/app/guest/s/[site]/route';
import { GET as portal } from '@/app/api/portal/route';
import { POST as postConnect, GET as connect } from '@/app/api/connect/route';
import { POST as login } from '@/app/api/login/route';
import {GET as grantStatus} from '@/app/api/connect/status/route';
import * as portalSource from '@/lib/network/portal-source';
const mac='aa:bb:cc:dd:ee:ff', ap='11:22:33:44:55:66';
const template={id:'t1',publishedRevisionId:'r1',publishedRevision:{id:'r1',layoutJson:{elements:[{type:'video_gate',enabled:true}]}}};
const campaign={id:'c1',ssid:'Open',unifiSite:'s1',wlanConfId:'w1',active:true,startTime:new Date(Date.now()-3600000),endTime:new Date(Date.now()+3600000),template,redirectUrl:'https://example.org/thanks'};
const ownedRecord=()=>({key:'campaignHotspot:owned:conn:s1',value:{version:1,connectionId:'conn',site:'s1',wlans:[{wlanId:'w1',originalGuest:false}]}});
let authorized=false;let nativeEnd=0;
const nativeGuest=()=>({mac,expired:false,end:(nativeEnd||Date.now()+(m.authorize.mock.calls.at(-1)?.[1]??1)*60000)/1000});
let wlan:any;
let client:any;
const request=(path:string,body?:any)=>new NextRequest('https://portal.example'+path,body?{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}}:undefined);
async function session(){const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));expect(response.status).toBe(200);return (await response.json()).data.portalSessionId;}
beforeEach(()=>{
  vi.resetAllMocks();process.env.CAMPAIGN_HOTSPOT_ENABLED='true';process.env.UNIFI_PORTAL_SERVER='192.168.1.253';process.env.NEXT_PUBLIC_APP_URL='https://portal.example';
  m.hints.mockResolvedValue([]);authorized=false;nativeEnd=0;wlan={_id:'w1',name:'Open',enabled:true,security:'open',is_guest:true};client={mac,essid:'Open',ap_mac:ap,is_wired:false};
  m.resolve.mockResolvedValue({id:'conn',baseUrl:'https://controller',username:'u',credentials:{password:'p'},config:{site:'s1'},isDefault:true});
  m.db.campaign.findMany.mockResolvedValue([campaign]);m.db.campaign.findFirst.mockResolvedValue(campaign);m.db.attendanceSession.findMany.mockResolvedValue([]);m.db.template.findUnique.mockResolvedValue(template);
  m.watched.mockResolvedValue(true);
  m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key==='campaignHotspot:owned:conn:s1'?ownedRecord():null);m.lockSet.mockResolvedValue('OK');m.lockEval.mockResolvedValue(1);
  m.request.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[nativeGuest()]:path==='stat/sta'?[{...client,authorized}]:path==='rest/wlanconf'?[{...wlan}]:path==='stat/device'?[{type:'uap',state:1,mac:ap,ip:'192.168.0.80'}]:path==='get/setting'?[{key:'guest_access',portal_enabled:true,auth:'custom',custom_ip:'192.168.1.253'},{key:'mgmt',x_ssh_username:'admin',x_ssh_password:'secret'}]:[]}));
  m.apRead.mockImplementation(async()=>({mac:ap,guestAuthorizedMacs:authorized?[mac]:[],vap_table:[{id:'w1',essid:'Open',up:true,state:'RUN',sta_table:(await m.request('stat/sta')).data.filter((s:any)=>s.ap_mac===ap&&s.essid==='Open').map((s:any)=>({mac:s.mac,authorized:s.authorized}))}]}));
  m.authorize.mockImplementation(async(_mac:string,minutes:number)=>{nativeEnd=Date.now()+minutes*60000;authorized=true;return true;});
});
afterEach(()=>vi.useRealTimers());
describe('UniFi external portal and signed authorization',()=>{
  it('normalizes legacy id into MAC and redirects only to configured HTTPS origin',async()=>{
    const response=await callback(request(`/guest/s/s1/?id=${mac}&ap=${ap}&ssid=Open&url=https://evil.example&idTemplate=evil`),{params:Promise.resolve({site:'s1'})});
    const target=new URL(response.headers.get('location')!);expect(target.origin).toBe('https://portal.example');expect(target.pathname).toBe('/portal');expect(target.searchParams.get('mac')).toBe(mac);expect(target.searchParams.get('unifiSite')).toBe('s1');expect(target.searchParams.has('id')).toBe(false);expect(target.searchParams.has('templateId')).toBe(false);
    expect((await callback(request('/guest/s/bad/?id=bad'),{params:Promise.resolve({site:'../bad'})})).status).toBe(400);
  });
  it('accepts legacy AP callbacks without ssid only after live identity resolution',async()=>{
    m.callbackSsid.mockResolvedValue('Open');
    const response=await callback(request(`/guest/s/s1/?id=${mac}&ap=${ap}`),{params:Promise.resolve({site:'s1'})});
    expect(response.status).toBe(302);expect(new URL(response.headers.get('location')!).searchParams.get('ssid')).toBe('Open');expect(m.callbackSsid).toHaveBeenCalledWith('s1',mac,ap);
  });
  it('bounds missing-SSID recovery and never authorizes while waiting for AP association',async()=>{
    const {GuestClientPendingError}=await import('@/lib/network/campaign-hotspot-policy');m.callbackSsid.mockRejectedValue(new GuestClientPendingError());
    const path=`/guest/s/s1/?id=${mac}&ap=${ap}`;
    const pending=await callback(request(path),{params:Promise.resolve({site:'s1'})});expect(pending.status).toBe(202);expect(await pending.text()).toContain('http-equiv="refresh"');expect(m.authorize).not.toHaveBeenCalled();
    const stopped=await callback(request(path+'&_portalRetry=10'),{params:Promise.resolve({site:'s1'})});expect(stopped.status).toBe(408);expect(await stopped.text()).not.toContain('http-equiv="refresh"');
  });
  it('rejects unknown site and live client mismatch before issuing a signed portal session',async()=>{
    expect((await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=other`))).status).toBe(403);
    client.essid='Other';expect((await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`))).status).toBe(403);
  });
  it('authorizes through controller after gates, caps time and returns configured redirect',async()=>{
    const token=await session();const response=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}&redirectUrl=https://evil.example`));
    expect(response.status).toBe(302);expect(response.headers.get('location')).toBe('https://example.org/thanks');expect(await response.text()).toBe('');expect(m.authorize).toHaveBeenCalledWith(mac,expect.any(Number),ap);expect(m.authorize.mock.calls[0][1]).toBeLessThanOrEqual(60);
    const post=await login(request('/api/login',{mac,ssid:'Open',portalSessionId:token}));expect((await post.json()).data.redirect).toBe('https://example.org/thanks');
  });
  it('keeps video and attendance gates ahead of controller authorization',async()=>{
    const token=await session();m.watched.mockResolvedValue(false);
    expect((await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`))).status).toBe(403);
    expect((await login(request('/api/login',{mac,ssid:'Open',portalSessionId:token}))).status).toBe(403);expect(m.authorize).not.toHaveBeenCalled();
  });
  it.each(['connect','login'] as const)('rechecks video completion at the %s native write boundary after AP preparation',async endpoint=>{
    const token=await session();
    const original=m.apRead.getMockImplementation()!;
    m.apRead.mockImplementation(async(...args:any[])=>{const result=await original(...args);m.watched.mockResolvedValue(false);return result;});
    const response=endpoint==='connect'?await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`)):await login(request('/api/login',{mac,ssid:'Open',portalSessionId:token}));
    expect(response.status).toBe(403);expect(m.authorize).not.toHaveBeenCalled();
  });
  it('fails closed on unsigned/malformed UniFi context instead of accepting a MikroTik URL',async()=>{
    for(const body of [{mac,ssid:'Open',unifiSite:'s1'},{mac,ssid:'Open',unifiSite:'s1',portalSessionId:'invalid'}]){
      const response=await login(request('/api/login',{...body,trial:'http://192.168.0.1/login'}));expect(response.status).toBeGreaterThanOrEqual(400);
      const params=new URLSearchParams(Object.entries({...body,trial:'http://192.168.0.1/login'}).filter((entry):entry is [string,string]=>typeof entry[1]==='string'));const get=await connect(request(`/api/connect?${params}`));expect(get.status).toBeGreaterThanOrEqual(400);
    }expect(m.authorize).not.toHaveBeenCalled();
  });
  it('waits for roaming AP evidence, rejects secured/expired campaigns and failed controller readback',async()=>{
    const token=await session();
    client.ap_mac='22:22:33:44:55:66';expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(202);expect(m.authorize).not.toHaveBeenCalled();
    client.ap_mac=ap;wlan.security='wpapsk';resetSharedCaches();/* WLAN config change observed after the cache window */expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(403);
    wlan.security='open';resetSharedCaches();m.db.campaign.findMany.mockResolvedValue([]);expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(403);
    m.db.campaign.findMany.mockResolvedValue([{...campaign,endTime:new Date(Date.now()-1)}]);expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(403);
    m.db.campaign.findMany.mockResolvedValue([campaign]);m.authorize.mockResolvedValue(false);expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(502);
  });
  it('rejects arbitrary signed runtime fallback templates without an eligible campaign',async()=>{
    m.db.campaign.findMany.mockResolvedValue([]);expect((await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1&id=unrelated`))).status).toBe(403);
  });
});

it('requires a completed attendance registration before authorizing either endpoint',async()=>{
 const time=new Date();template.publishedRevision.layoutJson.elements=[{type:'attendance_gate',enabled:true}];
 const meeting={id:'meeting',ssid:'Open',unifiSite:'s1',status:'ACTIVE',startTime:campaign.startTime,endTime:campaign.endTime,targetApMacs:[],campaignId:'c1',templateId:'t1',createdAt:time,updatedAt:time};
 m.db.attendanceSession.findMany.mockResolvedValue([meeting]);m.db.campaign.findUnique.mockResolvedValue(campaign);m.db.attendanceRegistration.findFirst.mockResolvedValue(null);
 const token=await session();expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(403);
 expect((await connect(request(`/api/connect?mac=${mac}&portalSessionId=${token}`))).status).toBe(403);expect(m.authorize).not.toHaveBeenCalled();
 template.publishedRevision.layoutJson.elements=[{type:'video_gate',enabled:true}];
});
it('keeps accepted authorization pending without showing a server error or redirecting early',async()=>{
 const token=await session();m.authorize.mockImplementation(async(_mac:string,minutes:number)=>{nativeEnd=Date.now()+minutes*60000;return true;});
 expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(202);
 const pending=await connect(request(`/api/connect?mac=${mac}&portalSessionId=${token}`));expect(pending.status).toBe(202);expect(pending.headers.get('location')).toBeNull();expect(await pending.text()).toContain('Đang mở quyền truy cập Internet');
 authorized=true;let reads=0;const initial=m.request.getMockImplementation()!;m.request.mockImplementation(async(path:string)=>path==='stat/sta'?{data:[{...client,authorized:++reads>=3}]}:initial(path));
 await login(request('/api/login',{mac,portalSessionId:token}));
 expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(200);
});
it('allows daily portal use without an effective meeting and rejects a missing signed client MAC',async()=>{
 template.publishedRevision.layoutJson.elements=[{type:'attendance_gate',enabled:true}];
 const token=await session();
 expect((await login(request('/api/login',{mac,portalSessionId:token}))).status).toBe(200);
 expect((await connect(request(`/api/connect?mac=${mac}&portalSessionId=${token}`))).status).toBe(302);
 m.authorize.mockClear();
 expect((await connect(request(`/api/connect?portalSessionId=${token}`))).status).toBeGreaterThanOrEqual(400);
 expect(m.authorize).not.toHaveBeenCalled();
 template.publishedRevision.layoutJson.elements=[{type:'video_gate',enabled:true}];
});

const invalidOwnership = [
  ['missing record', null],
  ['missing value', {key:'campaignHotspot:owned:conn:s1',value:null}],
  ['wrong version', {...ownedRecord(),value:{...ownedRecord().value,version:2}}],
  ['wrong key', {...ownedRecord(),key:'campaignHotspot:owned:other:s1'}],
  ['wrong connection', {...ownedRecord(),value:{...ownedRecord().value,connectionId:'other'}}],
  ['wrong site', {...ownedRecord(),value:{...ownedRecord().value,site:'other'}}],
  ['wrong WLAN', {...ownedRecord(),value:{...ownedRecord().value,wlans:[{wlanId:'other',originalGuest:false}]}}],
  ['preexisting guest', {...ownedRecord(),value:{...ownedRecord().value,wlans:[{wlanId:'w1',originalGuest:true}]}}],
  ['ambiguous WLAN ownership', {...ownedRecord(),value:{...ownedRecord().value,wlans:[{wlanId:'w1',originalGuest:false},{wlanId:'w1',originalGuest:false}]}}],
  ['malformed WLAN ownership', {...ownedRecord(),value:{...ownedRecord().value,wlans:[null]}}],
] as const;
describe('durable WLAN ownership boundary',()=>{
 it.each(invalidOwnership)('refuses to mint a session for %s',async(_description,record)=>{
  m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key.startsWith('campaignHotspot:owned:')?record:null);
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(response.status).toBe(403);expect((await response.json()).success).toBe(false);expect(m.authorize).not.toHaveBeenCalled();
 });
 it.each(invalidOwnership)('rechecks %s after minting before either authorization endpoint',async(_description,record)=>{
  const token=await session();m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key.startsWith('campaignHotspot:owned:')?record:null);
  const get=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`));
  const post=await login(request('/api/login',{mac,ssid:'Open',portalSessionId:token}));
  expect(get.status).toBe(403);expect(post.status).toBe(403);expect(get.headers.get('content-type')).toContain('text/html');expect(await get.text()).toContain('Mở lại trang WiFi');expect((await post.json()).success).toBe(false);expect(m.authorize).not.toHaveBeenCalled();
 });
 it('reads ownership by the exact default connection/site key',async()=>{
  await session();expect(m.db.systemSetting.findUnique).toHaveBeenCalledWith({where:{key:'campaignHotspot:owned:conn:s1'}});
 });
});

describe('newly associated clients awaiting controller visibility',()=>{
 it('renders while association is pending, but does not grant until the same live client appears',async()=>{
  const initial=m.request.getMockImplementation()!;
  let visible=false;
  m.request.mockImplementation(async(path:string)=>path==='stat/sta'&&!visible?{data:[]}:initial(path));
  const pending=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(pending.status).toBe(200);
  const body=await pending.json();expect(body.data.connectionPending).toBe(true);expect(body.data.layout).toBeTruthy();expect(m.authorize).not.toHaveBeenCalled();
  const clicked=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${body.data.portalSessionId}`));expect(clicked.status).toBe(202);expect(await clicked.text()).toContain('Đang xác thực kết nối WiFi');expect(m.authorize).not.toHaveBeenCalled();
  const timeout=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${body.data.portalSessionId}&_wifiRetry=45`));expect(timeout.status).toBe(408);expect(await timeout.text()).not.toContain('http-equiv="refresh"');
  visible=true;
  const ready=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(ready.status).toBe(200);expect((await ready.json()).data.portalSessionId).toEqual(expect.any(String));expect(m.authorize).not.toHaveBeenCalled();
 });
 it('does not authorize an AP mismatch while independent roaming evidence is unavailable',async()=>{
  client.ap_mac='22:22:33:44:55:66';
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(response.status).toBe(200);expect((await response.json()).data.connectionPending).toBe(true);expect(m.authorize).not.toHaveBeenCalled();
 });
 it('does not wait for an unknown client on a WLAN without durable campaign ownership',async()=>{
  const initial=m.request.getMockImplementation()!;
  m.request.mockImplementation(async(path:string)=>path==='stat/sta'?{data:[]}:initial(path));m.db.systemSetting.findUnique.mockResolvedValue(null);
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(response.status).toBe(403);expect((await response.json()).code).not.toBe('UNIFI_CLIENT_PENDING');expect(m.authorize).not.toHaveBeenCalled();
 });
});

function approvedRecord(){return {key:`unifi:portal-exempt:conn:s1:${mac}`,value:{version:1,connectionId:'conn',site:'s1',mac,ownerName:'Approved',deviceName:'Laptop',enabled:true,approvedAt:1,approvedBy:'admin',createdAt:1,updatedAt:1}};}
it('skips portal gates only for an approved MAC verified against the owned live WLAN',async()=>{
 m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key===ownedRecord().key?ownedRecord():where.key===approvedRecord().key?approvedRecord():null);
 m.watched.mockResolvedValue(false);
 const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1&redirectUrl=https://evil.example`));
 expect(response.status).toBe(200);expect((await response.json()).data).toEqual({bypass:true,redirectUrl:campaign.redirectUrl});expect(m.authorize).toHaveBeenCalledWith(mac,1440,ap);
 client.essid='Password';expect((await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`))).status).toBe(403);
});
it('cannot request exemption through query parameters or without live network identity',async()=>{
 const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1&bypass=true`));expect((await response.json()).data.bypass).toBeUndefined();expect(m.authorize).not.toHaveBeenCalled();
});
it('renders the published portal immediately while the station is pending, without authorizing it',async()=>{
 m.request.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[nativeGuest()]:path==='stat/sta'?[]:path==='rest/wlanconf'?[{...wlan}]:[{key:'guest_access',portal_enabled:true,auth:'custom',custom_ip:'192.168.1.253'}]}));
 const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));expect(response.status).toBe(200);const data=(await response.json()).data;expect(data.layout).toBeTruthy();expect(data.connectionPending).toBe(true);expect(m.authorize).not.toHaveBeenCalled();
});
it('invalidates a portal token after Reset WiFi and requires a fresh explicit connect',async()=>{
 const token=await session();const original=m.db.systemSetting.findUnique.getMockImplementation()!;
 m.db.systemSetting.findUnique.mockImplementation(async(args:any)=>args.where.key==='campaignHotspot:reset:c1'?{value:{version:1,epoch:'reset-1'}}:original(args));
 const response=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`));expect(response.status).not.toBe(200);expect(m.authorize).not.toHaveBeenCalled();
 const fresh=await session();expect(fresh).not.toBe(token);expect((await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${fresh}`))).status).toBe(302);
});


it('connects and redirects in one click when the AP sees the client before stat/sta does',async()=>{
 const initial=m.request.getMockImplementation()!;
 m.request.mockImplementation(async(path:string)=>path==='stat/sta'?{data:[]}:path==='stat/device'?{data:[{type:'uap',state:1,mac:ap,ip:'192.168.0.80'}]}:initial(path));
 m.apRead.mockImplementation(async()=>({mac:ap,guestAuthorizedMacs:authorized?[mac]:[],vap_table:[{id:'w1',essid:'Open',up:true,state:'RUN',sta_table:[{mac,authorized}]}]}));
 const token=await session();
 const response=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`));
 expect(response.status).toBe(302);expect(response.headers.get('location')).toBe('https://example.org/thanks');
 expect(await response.text()).toBe('');
});

it('resumes the same accepted grant across pending HTTP pages and redirects only after readback',async()=>{
 const store=new Map<string,any>();const original=m.db.systemSetting.findUnique.getMockImplementation()!;
 m.db.systemSetting.findUnique.mockImplementation(async(args:any)=>store.get(args.where.key)||original(args));
 m.db.systemSetting.upsert.mockImplementation(async({where,create,update}:any)=>{store.set(where.key,{key:where.key,value:structuredClone(store.has(where.key)?update.value:create.value)});});
 m.authorize.mockImplementation(async(_mac:string,minutes:number)=>{nativeEnd=Date.now()+minutes*60000;return true;});
 const token=await session(),url=`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`;
 expect((await connect(request(url))).status).toBe(202);const first=store.get(`campaignHotspot:session:conn:s1:${mac}`).value;
 expect((await connect(request(url+'&_wifiRetry=1'))).status).toBe(202);expect(m.authorize).toHaveBeenCalledTimes(1);
 authorized=true;const final=await connect(request(url+'&_wifiRetry=2'));expect(final.status).toBe(302);expect(final.headers.get('location')).toBe(campaign.redirectUrl);expect(m.authorize).toHaveBeenCalledTimes(1);
 expect(store.get(`campaignHotspot:session:conn:s1:${mac}`).value.expiresAt).toBe(first.expiresAt);
});
it('bounds the total pending time and gives a readable recovery screen on a controller refusal',async()=>{
 const token=await session();const original=m.request.getMockImplementation()!;m.request.mockImplementation(async(path:string)=>path==='stat/sta'?{data:[]}:original(path));
 const timed=await connect(request(`/api/connect?mac=${mac}&portalSessionId=${token}&_wifiStarted=${Date.now()-46000}`));expect(timed.status).toBe(408);expect(await timed.text()).not.toContain('http-equiv="refresh"');
 m.request.mockImplementation(original);m.authorize.mockResolvedValue(false);
 const refused=await connect(request(`/api/connect?mac=${mac}&portalSessionId=${token}`));expect(refused.status).toBe(502);expect(refused.headers.get('content-type')).toContain('text/html');expect(await refused.text()).toContain('Thử lại kết nối');
});

describe('ordinary active session roaming',()=>{
 function tracked(patch:Record<string,unknown>={}){
  client.wlanconf_id='w1';
  const value={version:1,state:'active',campaignId:'c1',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac,apMac:'22:33:44:55:66:77',authorizedAt:Date.now()-60000,expiresAt:Date.now()+25*60000,...patch};
  m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key===ownedRecord().key?ownedRecord():where.key===`campaignHotspot:session:conn:s1:${mac}`?{key:where.key,value}:null);
  return value;
 }
 it('restores a valid ordinary MAC session before presenting portal/video/attendance gates',async()=>{
  const old=tracked();m.watched.mockResolvedValue(false);
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(response.status).toBe(200);expect((await response.json()).data).toEqual({bypass:true,redirectUrl:campaign.redirectUrl});
  expect(m.authorize).toHaveBeenCalledWith(mac,24,ap);expect(m.db.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({update:{value:expect.objectContaining({authorizedAt:old.authorizedAt,expiresAt:old.expiresAt,apMac:ap})}}));
 });
 it('resumes a stale controller AP only after the new AP independently confirms the same WLAN',async()=>{
  tracked();client.ap_mac='22:33:44:55:66:77';m.watched.mockResolvedValue(false);
  const original=m.request.getMockImplementation()!;
  m.request.mockImplementation(async(path:string)=>path==='stat/device'?{data:[{mac:ap,type:'uap',state:1,ip:'192.168.0.10',vap_table:[{bssid:'12:22:33:44:55:66',wlanconf_id:'w1',essid:'Open',is_guest:true}]}]}:path==='get/setting'?{data:[{key:'guest_access',portal_enabled:true,auth:'custom',custom_ip:'192.168.1.253'},{key:'mgmt',x_ssh_username:'u',x_ssh_password:'p'}]}:original(path));
  m.apRead.mockImplementation(async()=>({mac:ap,guestAuthorizedMacs:authorized?[mac]:[],vap_table:[{bssid:'12:22:33:44:55:66',wlanconf_id:'w1',essid:'Open',is_guest:true,up:true,state:'RUN',sta_table:[{mac,authorized}]}]}));
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(response.status).toBe(200);expect((await response.json()).data.bypass).toBe(true);expect(m.authorize).toHaveBeenCalledWith(mac,24,ap);
 });
 it('terminates native callback redirects at the portal document before resuming an existing session',async()=>{
  tracked();const response=await callback(request(`/guest/s/s1/?id=${mac}&ap=${ap}&ssid=Open`),{params:Promise.resolve({site:'s1'})});
  expect(response.status).toBe(302);expect(new URL(response.headers.get('location')!).pathname).toBe('/portal');expect(m.authorize).not.toHaveBeenCalled();
  const resume=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));expect((await resume.json()).data).toEqual({bypass:true,redirectUrl:campaign.redirectUrl});
 });
 it('continues rendering the portal after an expired session, reset or a different WLAN',async()=>{
  for(const patch of [{expiresAt:Date.now()-1},{resetRequired:true},{wlanId:'other'},{campaignId:'other'}]){
   tracked(patch);m.authorize.mockClear();const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
   expect((await response.json()).data.bypass).toBeUndefined();expect(m.authorize).not.toHaveBeenCalled();
  }
 });
 it('waits for a resumed grant to propagate without asking the user to complete gates again',async()=>{
  tracked();m.authorize.mockResolvedValue(true);
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(response.status).toBe(409);expect((await response.json()).code).toBe('UNIFI_CLIENT_PENDING');
 });
});

describe('a popup kept open during a same-WLAN roam',()=>{
 function roam(next:string){
  // The fixture adds a destination AP to the controller device list; configuration
  // reads are cached for a few seconds, so model that window as elapsed.
  resetSharedCaches();
  client.ap_mac=next;client.wlanconf_id='w1';const prior=m.request.getMockImplementation()!;
  m.request.mockImplementation(async(path:string)=>path==='stat/device'?{data:[{type:'uap',state:1,mac:ap,ip:'192.168.0.80'},{type:'uap',state:1,mac:next,ip:'192.168.0.81'}]}:prior(path));
  m.apRead.mockImplementation(async(input:any)=>({mac:input.apMac,guestAuthorizedMacs:authorized?[mac]:[],vap_table:[{id:'w1',essid:'Open',up:true,state:'RUN',sta_table:input.apMac===next?[{mac,authorized}]:[]}]}));
 }
 it('renders the destination AP policy before consent when a T1 popup is opened after moving floors',async()=>{
  const next='22:33:44:55:66:77';roam(next);
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));
  expect(response.status).toBe(200);const data=(await response.json()).data;
  expect(data.params.apMac).toBe(next);expect(data.connectionPending).toBe(false);expect(m.authorize).not.toHaveBeenCalled();
  const result=await connect(request(`/api/connect?mac=${mac}&portalSessionId=${data.portalSessionId}`));expect(result.status).toBe(302);expect(m.authorize).toHaveBeenCalledWith(mac,expect.any(Number),next);
 });
 it('resolves a delayed popup at its actual AP even while the Controller omits the unauthenticated arrival',async()=>{
  const next='22:33:44:55:66:77';roam(next);const prior=m.request.getMockImplementation()!;
  m.request.mockImplementation(async path=>path==='stat/sta'?{data:[]}:prior(path));m.hints.mockResolvedValue([{mac,apMac:next,ssid:'Open',wlanId:'w1',observedAt:Date.now()}]);
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));expect(response.status).toBe(200);const data=(await response.json()).data;
  expect(data.params.apMac).toBe(next);expect(data.connectionPending).toBe(false);expect(m.authorize).not.toHaveBeenCalled();
 });
 it('selects destination attendance requirements when the old floor never received consent',async()=>{
  const next='22:33:44:55:66:77';roam(next);const time=new Date();
  m.db.attendanceSession.findMany.mockResolvedValue([{id:'destination-room',ssid:'Open',unifiSite:'s1',status:'ACTIVE',startTime:campaign.startTime,endTime:campaign.endTime,targetApMacs:[next],campaignId:'c1',templateId:'t1',createdAt:time,updatedAt:time}]);m.db.campaign.findUnique.mockResolvedValue(campaign);
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));expect(response.status).toBe(200);const data=(await response.json()).data;
  expect(data.params.apMac).toBe(next);expect(data.attendanceSession.id).toBe('destination-room');expect(m.authorize).not.toHaveBeenCalled();
 });
 it('refreshes a sleeping pre-13:00 page at the new AP with the post-reset epoch before explicit consent',async()=>{
  vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','360');
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-09T05:55:00Z');
  const daily={...campaign,startTime:new Date('2026-11-09T00:00:00Z'),endTime:new Date('2026-11-09T23:00:00Z')};
  m.db.campaign.findMany.mockResolvedValue([daily]);m.db.campaign.findFirst.mockResolvedValue(daily);
  const initial=m.db.systemSetting.findUnique.getMockImplementation()!;
  m.db.systemSetting.findUnique.mockImplementation(async(args:any)=>args.where.key==='campaignHotspot:sessionPolicy:c1'?{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.parse('2026-11-08T00:00:00Z')}}:initial(args));
  const old=await session(),next='22:33:44:55:66:77';vi.setSystemTime('2026-11-09T06:02:00Z');roam(next);
  const stale=await connect(request(`/api/connect?mac=${mac}&portalSessionId=${old}`));expect(stale.status).toBe(303);expect(new URL(stale.headers.get('location')!,'https://portal.example').pathname).toBe('/portal');expect(m.authorize).not.toHaveBeenCalled();
  const response=await portal(request(`/api/portal?mac=${mac}&ssid=Open&apMac=${ap}&unifiSite=s1`));expect(response.status).toBe(200);const data=(await response.json()).data;
  expect(data.portalSessionId).not.toBe(old);expect(data.params.apMac).toBe(next);expect(data.bypass).not.toBe(true);expect(m.authorize).not.toHaveBeenCalled();
  expect((await connect(request(`/api/connect?mac=${mac}&portalSessionId=${data.portalSessionId}`))).status).toBe(302);expect(m.authorize).toHaveBeenCalledWith(mac,expect.any(Number),next);
 });
 it('grants on the freshly proven destination AP without needing Forget Network or a new click',async()=>{
  const token=await session(),next='22:33:44:55:66:77';roam(next);
  const response=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`));
  expect(response.status).toBe(302);expect(m.authorize).toHaveBeenCalledWith(mac,expect.any(Number),next);
  const writes=m.db.systemSetting.upsert.mock.calls.map(([v])=>v.update.value);expect(writes.at(-1)).toMatchObject({state:'active',apMac:next});
 });
 it('finishes explicit consent when Controller omits a reset arrival and only fleet hints locate its actual AP',async()=>{
  const token=await session(),next='22:33:44:55:66:77';roam(next);
  const prior=m.request.getMockImplementation()!;m.request.mockImplementation(async path=>path==='stat/sta'?{data:[]}:prior(path));
  m.hints.mockResolvedValue([{mac,apMac:next,ssid:'Open',wlanId:'w1',observedAt:Date.now()}]);
  expect(m.authorize).not.toHaveBeenCalled();
  const response=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`));
  expect(response.status).toBe(302);expect(m.authorize).toHaveBeenCalledWith(mac,expect.any(Number),next);
  expect(m.db.systemSetting.upsert.mock.calls.at(-1)?.[0].update.value).toMatchObject({state:'active',apMac:next});
 });
 it('persists the actual AP when roaming occurs between dispatch and confirmation',async()=>{
  const token=await session(),next='22:33:44:55:66:77';
  m.authorize.mockImplementation(async(_mac:string,minutes:number)=>{nativeEnd=Date.now()+minutes*60000;authorized=true;roam(next);return true;});
  const response=await connect(request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`));expect(response.status).toBe(302);
  const writes=m.db.systemSetting.upsert.mock.calls.map(([v])=>v.update.value);expect(writes.at(-1)).toMatchObject({state:'active',apMac:next});
 });
 it('never transfers old consent across different AP-scoped attendance rules',async()=>{
  const token=await session(),next='22:33:44:55:66:77';roam(next);
  const time=new Date();m.db.attendanceSession.findMany.mockResolvedValue([{id:'new-room',ssid:'Open',unifiSite:'s1',status:'ACTIVE',startTime:campaign.startTime,endTime:campaign.endTime,targetApMacs:[next],campaignId:'c1',templateId:'t1',createdAt:time,updatedAt:time}]);m.db.campaign.findUnique.mockResolvedValue(campaign);
  const req=request(`/api/connect?mac=${mac}&ssid=Open&portalSessionId=${token}`);req.headers.set('accept','application/json');
  const response=await connect(req);expect(response.status).toBe(409);const body=await response.json();expect(body.code).toBe('PORTAL_SESSION_REFRESH');expect(new URL(body.portalUrl,'https://portal.example').searchParams.get('apMac')).toBe(next);
  expect(m.authorize).not.toHaveBeenCalled();
 });
});


describe('durable consent admission and read-only status',()=>{
 const enable=()=>{process.env.PORTAL_DURABLE_CONNECT_ENABLED='true';process.env.PORTAL_DURABLE_CONNECT_CANARY_MACS=mac;process.env.NETWORK_CREDENTIALS_KEY='a'.repeat(64);};
 afterEach(()=>{delete process.env.PORTAL_DURABLE_CONNECT_ENABLED;delete process.env.PORTAL_DURABLE_CONNECT_CANARY_MACS;});
 it('admits published countdown preparation through the durable worker without widening the MAC canary',async()=>{
  const original=template.publishedRevision.layoutJson;
  try{
   template.publishedRevision.layoutJson={elements:[{id:'ad-connect',type:'connect_button',enabled:true,countdownEnabled:true,countdownSeconds:5}] as any};
   const token=await session();enable();process.env.PORTAL_DURABLE_CONNECT_CANARY_MACS='00:00:00:00:00:02';
   m.db.portalGrantAttempt.upsert.mockImplementation(async({create}:any)=>({...create,revision:0,retries:0,leaseUntil:null}));
   const response=await postConnect(request('/api/connect',{mac,portalSessionId:token,countdown:'true',countdownElementId:'ad-connect'}));
   expect(response.status).toBe(202);expect(await response.json()).toMatchObject({code:'PORTAL_GRANT_PENDING'});expect(m.authorize).not.toHaveBeenCalled();
  }finally{template.publishedRevision.layoutJson=original;}
 });
 it('rejects automatic preparation for an element that was not enabled in the published layout',async()=>{
  const token=await session();enable();
  const response=await postConnect(request('/api/connect',{mac,portalSessionId:token,countdown:'true',countdownElementId:'forged'}));
  expect(response.status).toBe(403);expect(m.db.portalGrantAttempt.upsert).not.toHaveBeenCalled();expect(m.authorize).not.toHaveBeenCalled();
 });
 it('accepts validated consent without issuing native authorization in HTTP request',async()=>{
  const token=await session();enable();m.db.portalGrantAttempt.upsert.mockImplementation(async({create}:any)=>({...create,revision:0,retries:0,leaseUntil:null}));
  const response=await postConnect(request('/api/connect',{mac,ssid:'Open',portalSessionId:token}));
  expect(response.status).toBe(202);const body=await response.json();expect(body).toMatchObject({code:'PORTAL_GRANT_PENDING',state:'accepted'});expect(body.statusUrl).not.toContain(token);expect(m.authorize).not.toHaveBeenCalled();
 });
 it('does not duplicate the sealed DHCP lookup while admitting the same consent',async()=>{
  const token=await session();enable();const source=vi.spyOn(portalSource,'assertPortalRequestSource').mockResolvedValue('192.168.2.51');
  try{
   m.db.portalGrantAttempt.upsert.mockImplementation(async({create}:any)=>({...create,revision:0,retries:0,leaseUntil:null}));
   expect((await postConnect(request('/api/connect',{mac,ssid:'Open',portalSessionId:token}))).status).toBe(202);
   expect(source).toHaveBeenCalledTimes(1);expect(m.db.portalGrantAttempt.upsert.mock.calls[0][0].create.sourceIp).toBe('192.168.2.51');
  }finally{source.mockRestore();}
 });
 it('status returns ready only for the same signed identity and never issues a grant',async()=>{
  const token=await session();enable();let saved:any;m.db.portalGrantAttempt.upsert.mockImplementation(async({create}:any)=>saved={...create,revision:0,retries:0,leaseUntil:null});
  const accepted=await postConnect(request('/api/connect',{mac,ssid:'Open',portalSessionId:token}));const result=await accepted.json();
  m.db.portalGrantAttempt.findUnique.mockResolvedValue({...saved,state:'ready',redirectUrl:'https://example.org/thanks'});
  const req=request(result.statusUrl);req.headers.set('x-portal-session',token);req.headers.set('accept','application/json');
  const response=await connect(req);expect(response.status).toBe(200);expect(await response.json()).toMatchObject({data:{authorized:true,redirectUrl:'https://example.org/thanks'}});expect(m.authorize).not.toHaveBeenCalled();expect(m.db.portalGrantAttempt.updateMany).not.toHaveBeenCalled();
  const forged=request('/api/connect/status?attemptId='+saved.id);forged.headers.set('accept','application/json');expect((await connect(forged)).status).not.toBe(200);expect(m.authorize).not.toHaveBeenCalled();
 });
 it('cannot admit a durable attempt before completing published video gates',async()=>{
  const token=await session();enable();m.watched.mockResolvedValue(false);const response=await postConnect(request('/api/connect',{mac,ssid:'Open',portalSessionId:token}));expect(response.status).toBe(403);expect(m.db.portalGrantAttempt.upsert).not.toHaveBeenCalled();expect(m.authorize).not.toHaveBeenCalled();
 });
 it('reads signed attempt status without DHCP, policy, gates or controller even if they become unavailable',async()=>{
  const token=await session();enable();let saved:any;
  m.db.portalGrantAttempt.upsert.mockImplementation(async({create}:any)=>saved={...create,revision:0,retries:0,leaseUntil:null});
  await postConnect(request('/api/connect',{mac,ssid:'Open',portalSessionId:token}));
  m.db.portalGrantAttempt.findUnique.mockResolvedValue({...saved,state:'ready',redirectUrl:'https://example.org/thanks'});
  m.db.campaign.findMany.mockRejectedValue(Error('policy unavailable'));m.resolve.mockRejectedValue(Error('controller unavailable'));m.watched.mockResolvedValue(false);
  vi.stubEnv('PORTAL_SOURCE_BINDING_ENABLED','true');vi.stubEnv('PORTAL_SOURCE_PRESERVED','true');
  try{
   for(const handler of [grantStatus,connect]){
    const req=request('/api/connect/status?attemptId='+saved.id);req.headers.set('x-portal-session',token);req.headers.set('accept','application/json');
    const response=await handler(req);expect(response.status).toBe(200);expect(await response.json()).toMatchObject({data:{authorized:true,redirectUrl:'https://example.org/thanks'}});
   }
   const forged=request('/api/connect/status?attemptId='+saved.id);forged.headers.set('x-portal-session',token+'x');expect((await grantStatus(forged)).status).toBe(403);
   expect(m.authorize).not.toHaveBeenCalled();expect(m.db.portalGrantAttempt.updateMany).not.toHaveBeenCalled();
  }finally{vi.unstubAllEnvs();}
 });
 it('never reports an old ready attempt as success after a Reset',async()=>{
  const token=await session();enable();let saved:any;
  m.db.portalGrantAttempt.upsert.mockImplementation(async({create}:any)=>saved={...create,revision:0,retries:0,leaseUntil:null});
  await postConnect(request('/api/connect',{mac,ssid:'Open',portalSessionId:token}));
  m.db.portalGrantAttempt.findUnique.mockResolvedValue({...saved,state:'ready',redirectUrl:'https://example.org/thanks'});
  m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key==='campaignHotspot:reset:c1'?{value:{version:1,epoch:'reset-now'}}:null);
  const req=request('/api/connect/status?attemptId='+saved.id);req.headers.set('x-portal-session',token);req.headers.set('accept','application/json');
  expect((await grantStatus(req)).status).toBe(403);expect(m.authorize).not.toHaveBeenCalled();
 });
});


it('returns a stable rotation destination only after grant proof and advances on the next consent',async()=>{
 const rows=new Map<string,any>();
 m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>where.key==='campaignHotspot:owned:conn:s1'?ownedRecord():rows.get(where.key)||null);
 m.db.systemSetting.upsert.mockImplementation(async({where,create,update}:any)=>{const row=rows.has(where.key)?{...rows.get(where.key),...update}:create;rows.set(where.key,structuredClone(row));return row;});
 m.db.$transaction.mockImplementation(async ops=>Promise.all(ops));
 m.db.campaign.findMany.mockResolvedValue([{...campaign,redirectPolicy:{version:1,mode:'rotation',targets:[{id:'one',url:'https://one.example'},{id:'two',url:'https://two.example'}]}}]);
 const token=await session();
 const go=()=>connect(request(`/api/connect?mac=${mac}&portalSessionId=${token}`));
 const first=await go();expect(first.headers.get('location')).toBe('https://one.example/');
 const again=await go();expect(again.headers.get('location')).toBe('https://one.example/');
 const saved=[...rows.entries()].find(([,row])=>row.value?.campaignId==='c1'&&row.value?.state==='active')!;
 expect(saved).toBeDefined();rows.set(saved[0],{...saved[1],value:{...saved[1].value,state:'revoked',expiresAt:0}});authorized=false;
 const next=await go();expect(next.headers.get('location')).toBe('https://two.example/');
});
