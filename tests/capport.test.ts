import {describe,it,expect,vi,beforeEach} from 'vitest';
import {capportState,handleCapportRequest,CAPPORT_ARRIVAL_BUDGET_MS,CAPPORT_RESPONSE_BUDGET_MS,type CapportEvidence} from '../src/lib/network/capport';
import {resolveCapportSource,uniqueCapportStation,verifyCapportLease} from '../src/lib/network/capport-identity';
import {GuestClientPendingError} from '../src/lib/network/campaign-hotspot-policy';
const now=Date.UTC(2026,10,5,3);
const env={CAPPORT_ENABLED:'true',CAPPORT_SOURCE_PRESERVED:'true',CAPPORT_PROXY_TOKEN:'a'.repeat(64),CAPPORT_CLIENT_CIDRS:'192.168.0.0/22',CAPPORT_INFRASTRUCTURE_IPS:'192.168.0.1,192.168.0.2,192.168.1.1,192.168.1.253'};
const scope={connectionId:'u1',site:'default',campaignId:'c1',wlanId:'w1',ssid:'Guest',mac:'02:11:22:33:44:55',apMac:'02:aa:bb:cc:dd:ee'};
function evidence():CapportEvidence{return {scope,campaignEnd:now+900000,controllerAuthorized:true,apAuthorized:true,session:{...scope,version:1,state:'active',authorizedAt:now-10000,expiresAt:now+600000,nativeExpiresAt:now+300000,authorizationResetEpoch:''},policy:{version:1,sessionMinutes:240,workSessionEnabled:false},resetEpoch:'',resetAt:null,exempt:false};}
function request(query='',headers:Record<string,string>={}){return new Request('https://wifi.nxbctqg.net/api/captive'+query,{headers:{host:'wifi.nxbctqg.net','x-capport-authority':'wifi.nxbctqg.net','x-capport-proxy-token':env.CAPPORT_PROXY_TOKEN,'x-capport-client-ip':'192.168.2.100','x-capport-proto':'https',...headers}});}
describe('CAPPORT source boundary',()=>{
 it('requires sealed source and refuses direct forged forwarding headers',()=>{expect(resolveCapportSource(request(),env)).toBe('192.168.2.100');const cases:Record<string,string>[]=[{'x-capport-proxy-token':''},{'x-capport-client-ip':'192.168.0.1'},{'x-capport-client-ip':'8.8.8.8'},{'x-capport-client-ip':'192.168.2.100, 192.168.2.101'},{'x-capport-proto':'http'},{'x-capport-authority':'evil.example'},{'x-capport-authority':''},{'x-capport-client-ip':'192.168.1.1'}];for(const headers of cases)expect(()=>resolveCapportSource(request('',headers),env)).toThrow();});
 it('accepts the sealed external authority when the frontend relay rewrites Host to the backend',()=>{expect(resolveCapportSource(request('',{host:'127.0.0.1:3001'}),env)).toBe('192.168.2.100');});
 it('requires sealed authority even if the unsealed Host looks canonical',()=>{const r=request();r.headers.delete('x-capport-authority');expect(()=>resolveCapportSource(r,env)).toThrow();expect(()=>resolveCapportSource(request('',{'x-capport-authority':'wifi.nxbctqg.net, evil.example'}),env)).toThrow();});
 it('requires deployment source preservation and complete allow/deny configuration',()=>{for(const key of ['CAPPORT_SOURCE_PRESERVED','CAPPORT_PROXY_TOKEN','CAPPORT_CLIENT_CIDRS','CAPPORT_INFRASTRUCTURE_IPS'])expect(()=>resolveCapportSource(request(),{...env,[key]:''})).toThrow();});
 it('ignores query identity, cookies and generic forwarding headers',()=>{expect(resolveCapportSource(request('?mac=02:ff:ff:ff:ff:ff&ip=192.168.2.101',{cookie:'session=stolen','x-forwarded-for':'192.168.2.101','x-real-ip':'192.168.2.101'}),env)).toBe('192.168.2.100');});
 it('rejects duplicate IPs, MACs, stale controller stations and wired clients',()=>{const station={ip:'192.168.2.100',mac:scope.mac,is_wired:false,last_seen:now/1000};expect(uniqueCapportStation([station],station.ip,now)).toEqual(station);for(const rows of [[station,station],[station,{...station,ip:'192.168.2.101'}],[{...station,last_seen:now/1000-121}],[{...station,is_wired:true}]])expect(()=>uniqueCapportStation(rows,station.ip,now)).toThrow();});
 it('requires unique bound DHCP active identity',()=>{const lease={address:'192.168.2.99','mac-address':'02:99:99:99:99:99','active-address':'192.168.2.100','active-mac-address':scope.mac,status:'bound'};expect(()=>verifyCapportLease([lease],'192.168.2.100',scope.mac)).not.toThrow();for(const rows of [[lease,lease],[{...lease,status:'waiting'}],[{...lease,'active-mac-address':'02:ff:ff:ff:ff:ff'}]])expect(()=>verifyCapportLease(rows,'192.168.2.100',scope.mac)).toThrow();});
});
describe('CAPPORT state',()=>{
 beforeEach(()=>{vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','false');vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','390');});
 it('does not offer early extension when the Portal only reauthorizes expired grants',()=>{
  const e=evidence();e.session!.expiresAt=now+30000;
  expect(capportState(e,now)).toMatchObject({captive:false,'seconds-remaining':30,'can-extend-session':false});
  expect(capportState(e,now+30000)).toEqual({captive:true,'user-portal-url':capportState(e,now)['user-portal-url']});
 });
 it('keeps a managed meeting client captive until attendance is complete again',()=>{
  const e=evidence();e.attendancePermitted=false;
  expect(capportState(e,now)).toMatchObject({captive:true});
  expect(capportState(e,now)['user-portal-url']).toContain('/portal');
 });
 it('bounds remaining time by ledger, campaign and native timeout',()=>{expect(capportState(evidence(),now)).toMatchObject({captive:false,'seconds-remaining':300});const e=evidence();e.campaignEnd=now+20000;expect(capportState(e,now)['seconds-remaining']).toBe(20);});
 it('requires fresh native and AP authorization plus current ordinary ledger',()=>{const changes:Partial<CapportEvidence>[]=[{controllerAuthorized:false},{apAuthorized:false},{session:null},{resetEpoch:'new'},{resetAt:now-5000}];for(const change of changes)expect(capportState({...evidence(),...change},now).captive).toBe(true);for(const change of [{state:'revoked'},{resetRequired:true},{expiresAt:now},{nativeExpiresAt:now},{mac:'02:ff:ff:ff:ff:ff'},{campaignId:'other'},{roamingResetEpoch:'old'},{authorizationPendingUntil:now+5000}]){const e=evidence();e.session={...e.session!,...change} as any;expect(capportState(e,now).captive).toBe(true);}});
 it('returns captive after the work-session boundary even when the ledger and native grant run longer',()=>{const e=evidence();const boundary=Date.UTC(2026,10,5,6,30);e.policy={version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:now-60000};e.session={...e.session!,expiresAt:boundary+600000,nativeExpiresAt:boundary+600000};e.campaignEnd=boundary+900000;expect(capportState(e,boundary-1000)['seconds-remaining']).toBe(1);expect(capportState(e,boundary).captive).toBe(true);});
 it('accepts legacy missing epochs only when authorization follows both current work and manual reset fences',()=>{const e=evidence();delete e.session!.authorizationResetEpoch;e.policy={version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:now-60000};e.resetEpoch='manual-w-123-456';e.resetAt=now-20000;expect(capportState(e,now).captive).toBe(false);e.session!.authorizedAt=now-120000;expect(capportState(e,now).captive).toBe(true);});
 it('does not turn exemption configuration into authorization',()=>{const e=evidence();e.exempt=true;e.session={...e.session!,accessMode:'exempt'};e.apAuthorized=false;expect(capportState(e,now).captive).toBe(true);e.apAuthorized=true;expect(capportState(e,now).captive).toBe(false);});
 it('preserves an enabled exempt grant across work reset epochs while honoring a manual reset fence',()=>{const e=evidence();e.exempt=true;e.resetEpoch='w-123-456';e.campaignEnd=now+1000;e.session={...e.session!,accessMode:'exempt'};expect(capportState(e,now)['seconds-remaining']).toBe(300);e.resetAt=now-5000;expect(capportState(e,now).captive).toBe(true);});
 it('returns a canonical TLS portal with only verified context, no session bearer',()=>{const body=capportState(evidence(),now);const url=new URL(body['user-portal-url']);expect(url.origin).toBe('https://wifi.nxbctqg.net');expect(url.pathname).toBe('/portal');expect(url.searchParams.get('mac')).toBe(scope.mac);expect(url.searchParams.has('portalSessionId')).toBe(false);});
});
describe('CAPPORT HTTP',()=>{
 beforeEach(()=>vi.useRealTimers());
 it('uses the RFC media type, no caching, no cookies and no CORS wildcard',async()=>{const reader=vi.fn(async()=>evidence());const response=await handleCapportRequest(request('?mac=other'),{env,readEvidence:reader,now:()=>now});expect(response.status).toBe(200);expect(reader).toHaveBeenCalledWith('192.168.2.100');expect(response.headers.get('content-type')).toBe('application/captive+json');expect(response.headers.get('cache-control')).toContain('no-store');expect(response.headers.get('set-cookie')).toBeNull();expect(response.headers.get('access-control-allow-origin')).toBeNull();expect(await response.json()).toMatchObject({captive:false});});
 it('rechecks fresh evidence after a transient join/roam failure instead of immediately returning 503',async()=>{
  vi.useFakeTimers();
  try {
   let attempts=0;
   const responsePromise=handleCapportRequest(request(),{env,readEvidence:async()=>{if(++attempts<3)throw Error('association not yet synchronized');return evidence();},now:()=>now});
   await vi.runAllTimersAsync();
   const response=await responsePromise;
   expect(response.status).toBe(200);expect(attempts).toBe(3);
   expect(await response.json()).toMatchObject({captive:false});
  }finally{vi.useRealTimers();}
 });
 it('bounds failed evidence retries and never substitutes a previous client state',async()=>{
  vi.useFakeTimers();
  try {
   let attempts=0;
   const responsePromise=handleCapportRequest(request(),{env,readEvidence:async()=>{attempts++;throw Error('offline');}});
   await vi.runAllTimersAsync();const response=await responsePromise;
   expect(attempts).toBe(3);expect(response.status).toBe(503);
   expect(await response.text()).not.toContain('user-portal-url');
  }finally{vi.useRealTimers();}
 });
 it('uses the latest reset state when evidence recovers during a retry',async()=>{
  vi.useFakeTimers();
  try {
   let attempts=0;
   const responsePromise=handleCapportRequest(request(),{env,readEvidence:async()=>{if(++attempts===1)throw Error('roaming');return {...evidence(),resetEpoch:'new-reset'};},now:()=>now});
   await vi.runAllTimersAsync();const response=await responsePromise;
   expect(response.status).toBe(200);expect(attempts).toBe(2);
   expect(await response.json()).toMatchObject({captive:true});
  }finally{vi.useRealTimers();}
 });
 it('does not start another evidence read after a slow controller failure',async()=>{
  vi.useFakeTimers();
  try {
   let attempts=0;
   const responsePromise=handleCapportRequest(request(),{env,readEvidence:async()=>{attempts++;await new Promise(resolve=>setTimeout(resolve,5000));throw Error('timeout');}});
   await vi.runAllTimersAsync();expect((await responsePromise).status).toBe(503);expect(attempts).toBe(1);
  }finally{vi.useRealTimers();}
 });
 it('waits for a verified DHCP arrival to reach AP discovery instead of failing its first OS probe',async()=>{
  vi.useFakeTimers();try{
   const start=Date.now();const responsePromise=handleCapportRequest(request(),{env,readEvidence:async()=>{if(Date.now()-start<2000)throw new GuestClientPendingError();return {...evidence(),session:null};},now:()=>now});
   await vi.runAllTimersAsync();const response=await responsePromise;expect(response.status).toBe(200);expect(await response.json()).toMatchObject({captive:true});expect(Date.now()-start).toBeLessThanOrEqual(CAPPORT_ARRIVAL_BUDGET_MS);
  }finally{vi.useRealTimers();}
 });
 it('answers within the response budget even when one evidence read hangs, so the OS can fall back to its HTTP probe',async()=>{
  vi.useFakeTimers();try{
   const start=Date.now();let finished=false;
   const responsePromise=handleCapportRequest(request(),{env,readEvidence:()=>new Promise<CapportEvidence>(resolve=>setTimeout(()=>resolve(evidence()),15000))}).then(r=>{finished=true;return r;});
   await vi.advanceTimersByTimeAsync(CAPPORT_RESPONSE_BUDGET_MS+10);
   expect(finished).toBe(true);expect((await responsePromise).status).toBe(503);expect(Date.now()-start).toBeLessThanOrEqual(CAPPORT_RESPONSE_BUDGET_MS+10);
   await vi.runAllTimersAsync();
  }finally{vi.useRealTimers();}
 });
 it('bounds an arrival that never obtains fresh AP proof without returning a guessed Portal URL',async()=>{
  vi.useFakeTimers();try{
   const start=Date.now();const responsePromise=handleCapportRequest(request(),{env,readEvidence:async()=>{throw new GuestClientPendingError();}});
   await vi.runAllTimersAsync();const response=await responsePromise;expect(response.status).toBe(503);expect(await response.text()).not.toContain('user-portal-url');
   // Mobile OSes abandon slow CAPPORT APIs; fail fast so they fall back to the HTTP probe.
   expect(Date.now()-start).toBeLessThanOrEqual(CAPPORT_ARRIVAL_BUDGET_MS);
  }finally{vi.useRealTimers();}
 });
 it('fails generically without leaking identity or stale previous success on controller outage',async()=>{const response=await handleCapportRequest(request(),{env,readEvidence:async()=>{throw Error('password secret MAC '+scope.mac);}});expect(response.status).toBe(503);expect(response.headers.get('retry-after')).toBe('5');expect(await response.text()).not.toContain(scope.mac);});
 it('stays disabled by default and never reads controllers for untrusted traffic',async()=>{const readEvidence=vi.fn();for(const config of [{},env]){const response=await handleCapportRequest(request('',{'x-capport-proxy-token':'bad'}),{env:config,readEvidence});expect(response.status).toBe(503);}expect(readEvidence).not.toHaveBeenCalled();});
});

it('keeps CAPPORT non-captive for a queued MAC at 15:30 until its actual reset turn',()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');
 try{const e=evidence(),base=Date.UTC(2026,10,5,6);e.policy={version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:now-60000};e.session={...e.session!,workResetQueueVersion:1,workResetAt:base,expiresAt:base+86400000,nativeExpiresAt:base+86400000-60000};e.campaignEnd=base+86400000;e.resetEpoch='';expect(capportState(e,base+150*60000).captive).toBe(false);e.session.state='revoked';expect(capportState(e,base+150*60000).captive).toBe(true);}finally{vi.unstubAllEnvs();}
});

describe('staff LAN once every guest SSID is on the MikroTik Hotspot gateway',()=>{
 it('answers captive:false at once without reading controller evidence',async()=>{
  const readEvidence=vi.fn();
  const response=await handleCapportRequest(request(),{env,readEvidence,unifiGuestActive:async()=>false});
  expect(response.status).toBe(200);expect(await response.json()).toMatchObject({captive:false});expect(readEvidence).not.toHaveBeenCalled();
 });
 it('still rejects untrusted traffic before answering',async()=>{
  const response=await handleCapportRequest(request('',{'x-capport-proxy-token':'bad'}),{env,unifiGuestActive:async()=>false});
  expect(response.status).toBe(503);
 });
});
