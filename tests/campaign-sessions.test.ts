import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({rows:new Map<string,any>(),set:vi.fn(),eval:vi.fn(),upsert:vi.fn(),apRead:vi.fn()}));
vi.mock('@/lib/network/ap-ssh',()=>({readManagedApSnapshot:m.apRead}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:async({where}:any)=>m.rows.get(where.key)||null,upsert:m.upsert}}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set,eval:m.eval}}));
import {authorizeTimedGuest,expireTimedGuest,releaseTimedGuest,sessionKey} from '@/lib/network/campaign-sessions';
import {sessionPolicyKey,validateSessionMinutes} from '@/lib/network/campaign-session-policy';
const scope={campaignId:'c1',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac:'aa:bb:cc:dd:ee:ff',apMac:'11:22:33:44:55:66'};
const now=new Date('2026-10-29T05:00:00Z');const end=new Date('2026-10-30T05:00:00Z');
let live:any;let client:any;
beforeEach(()=>{vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','360');
 vi.resetAllMocks();m.rows.clear();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);
 live={mac:scope.mac,essid:'Open',ap_mac:scope.apMac,is_wired:false,authorized:false};
 m.set.mockResolvedValue('OK');m.eval.mockResolvedValue(1);
 m.upsert.mockImplementation(async({where,create,update}:any)=>{const row={key:where.key,value:structuredClone(m.rows.has(where.key)?update.value:create.value)};m.rows.set(where.key,row);return row;});
 client={authorizeGuest:vi.fn(async()=>{live.authorized=true;return true;}),unauthorizeGuest:vi.fn(async()=>{if(live)live.authorized=false;return true;}),kickClient:vi.fn(async()=>true),siteRequest:vi.fn(async(path:string)=>({data:live?[{...live,...(path==='stat/guest'?{expired:!live.authorized,end:(m.rows.get(sessionKey(scope))?.value.expiresAt-(m.rows.get(sessionKey(scope))?.value.relativeGrantPending?15000:0))/1000}:{})}]:[]}))};
});
afterEach(()=>vi.useRealTimers());
const grant=()=>authorizeTimedGuest(scope,client,end,async()=>live);
describe('campaign session limits',()=>{
 it.each([30,60])('persists intent before granting a bounded native timeout for %i Portal minutes and survives a process restart',async minutes=>{
  m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:minutes}});await grant();
  expect(client.authorizeGuest).toHaveBeenCalledWith(scope.mac,minutes,scope.apMac);
  expect(m.upsert.mock.invocationCallOrder[0]).toBeLessThan(client.authorizeGuest.mock.invocationCallOrder[0]);
  const stored=m.rows.get(sessionKey(scope)).value;expect(stored.state).toBe('active');expect(stored.expiresAt-stored.authorizedAt).toBe(minutes*60000);
  vi.setSystemTime(stored.expiresAt);expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
  expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(client.kickClient).toHaveBeenCalledWith(scope.mac);
 });
 it('does not extend the expiry when the connect request is repeated',async()=>{
  await grant();const expiry=m.rows.get(sessionKey(scope)).value.expiresAt;vi.setSystemTime(now.getTime()+60000);await grant();
  expect(client.authorizeGuest).toHaveBeenCalledTimes(1);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(expiry);
 });
 it('keeps the default at 240 minutes and caps a configured duration at campaign end',async()=>{
  await authorizeTimedGuest(scope,client,new Date(now.getTime()+30*60000),async()=>live);expect(client.authorizeGuest).toHaveBeenCalledWith(scope.mac,29,scope.apMac);
 });
 it('never grants if durable persistence fails or another process holds the lock',async()=>{
  m.upsert.mockRejectedValueOnce(Error('DB unavailable'));await expect(grant()).rejects.toThrow();expect(client.authorizeGuest).not.toHaveBeenCalled();
  m.set.mockResolvedValue(null);await expect(grant()).rejects.toThrow();expect(client.authorizeGuest).not.toHaveBeenCalled();
 });
 it('F-841a667ac2: a failed pre-native check ends the pending intent so recovery cannot replay it',async()=>{
  await expect(authorizeTimedGuest(scope,client,end,async()=>live,false,undefined,undefined,undefined,async()=>{throw Object.assign(Error('source changed'),{status:403});})).rejects.toThrow('source changed');
  expect(client.authorizeGuest).not.toHaveBeenCalled();
  expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'pending',expiresAt:0,authorizationPendingUntil:0});
 });
 it('retains an uncertain authorization as pending so the worker can revoke it',async()=>{
  client.authorizeGuest.mockRejectedValueOnce(Error('timeout'));await expect(grant()).rejects.toThrow();expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
  expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');vi.setSystemTime(now.getTime()+45001);expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
 });
 it('does not revoke early, kick another SSID, or touch a wired client',async()=>{
  await grant();expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
  vi.setSystemTime(now.getTime()+240*60000);live.essid='Password';expect(await expireTimedGuest(sessionKey(scope),client)).toBe('skipped');expect(client.unauthorizeGuest).not.toHaveBeenCalled();expect(client.kickClient).not.toHaveBeenCalled();
  live.essid='Open';live.is_wired=true;expect(await expireTimedGuest(sessionKey(scope),client)).toBe('skipped');
 });
 it('retains an expired offline session, then revokes and kicks on its next association',async()=>{
  await grant();vi.setSystemTime(now.getTime()+240*60000);const connected=live;live=null;
  expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');expect(client.kickClient).not.toHaveBeenCalled();
  live={...connected,authorized:false};expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(client.kickClient).toHaveBeenCalledWith(scope.mac);
 });
 it('retries a refused revoke and stops all mutation after losing the lease',async()=>{
  await grant();vi.setSystemTime(now.getTime()+240*60000);client.unauthorizeGuest.mockResolvedValue(false);
  await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow();expect(m.rows.get(sessionKey(scope)).value.state).not.toBe('revoked');expect(client.kickClient).not.toHaveBeenCalled();
  m.eval.mockResolvedValue(0);client.unauthorizeGuest.mockClear();await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow();expect(client.unauthorizeGuest).not.toHaveBeenCalled();
 });
 it.each([0,-1,1.5,1441,'30',null,Infinity])('rejects invalid duration %s',input=>expect(()=>validateSessionMinutes(input)).toThrow());
});

it('does not revoke a session whose WLAN changed since the worker snapshot',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);
 expect(await expireTimedGuest(sessionKey(scope),client,{...scope,wlanId:'previous-wlan'})).toBe('not-due');
 expect(client.unauthorizeGuest).not.toHaveBeenCalled();
});
it('preserves the original deadline when a reconnect is reported unauthorized',async()=>{
 m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:30}});await grant();const original=structuredClone(m.rows.get(sessionKey(scope)).value);
 vi.setSystemTime(now.getTime()+10*60000);live.authorized=false;await grant();
 expect(client.authorizeGuest).toHaveBeenLastCalledWith(scope.mac,19,scope.apMac);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(original.expiresAt);expect(m.rows.get(sessionKey(scope)).value.authorizedAt).toBe(original.authorizedAt);
});
it('does not kick a device that switches to a password SSID during unauthorization',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);client.unauthorizeGuest.mockImplementation(async()=>{live.essid='Password';live.authorized=false;return true;});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('skipped');expect(client.kickClient).not.toHaveBeenCalled();
});

it('retires a session after ownership cleanup without controller mutation, but preserves a newer grant',async()=>{
 await grant();const old=structuredClone(m.rows.get(sessionKey(scope)).value);
 await releaseTimedGuest(sessionKey(scope),old);expect(m.rows.get(sessionKey(scope)).value.state).toBe('released');expect(client.unauthorizeGuest).not.toHaveBeenCalled();
 vi.setSystemTime(now.getTime()+60000);await grant();
 const current=structuredClone(m.rows.get(sessionKey(scope)).value);await releaseTimedGuest(sessionKey(scope),old);expect(m.rows.get(sessionKey(scope)).value).toEqual(current);
});
it('does not kick when duplicate MAC observations appear during unauthorization',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);let ambiguous=false;
 client.unauthorizeGuest.mockImplementation(async()=>{ambiguous=true;return true;});
 client.siteRequest.mockImplementation(async()=>({data:ambiguous?[live,{...live,essid:'Password'}]:[live]}));
 await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow();expect(client.kickClient).not.toHaveBeenCalled();
});

const exemptionKeyForScope=()=>`unifi:portal-exempt:${scope.connectionId}:${scope.site}:${scope.mac}`;
function approve(){m.rows.set(exemptionKeyForScope(),{key:exemptionKeyForScope(),value:{version:1,connectionId:scope.connectionId,site:scope.site,mac:scope.mac,ownerName:'Person',deviceName:'Laptop',enabled:true,approvedAt:now.getTime(),approvedBy:'admin',createdAt:now.getTime(),updatedAt:now.getTime()}});}
it('automatically grants an approved device and renews without campaign expiry limits',async()=>{
 approve();await authorizeTimedGuest(scope,client,new Date(now.getTime()+60000),async()=>live);
 expect(client.authorizeGuest).toHaveBeenCalledWith(scope.mac,1440,scope.apMac);expect(m.rows.get(sessionKey(scope)).value.accessMode).toBe('exempt');
 await grant();expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
 vi.setSystemTime(now.getTime()+13*60*60000);await grant();expect(client.authorizeGuest).toHaveBeenCalledTimes(2);
});
it('never expires an approved device, including a previously timed grant',async()=>{
 await grant();approve();vi.setSystemTime(now.getTime()+240*60000);
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');expect(client.unauthorizeGuest).not.toHaveBeenCalled();
 await grant();expect(m.rows.get(sessionKey(scope)).value.accessMode).toBe('exempt');
});
it('F-9430d39a73: a site exemption never keeps a managed meeting grant alive past its expiry',async()=>{
 approve();const meeting={...scope,campaignId:'meeting_m1',ssid:'WIFI PHÒNG HỌP'};
 m.rows.set(sessionKey(meeting),{key:sessionKey(meeting),value:{...meeting,version:1,state:'active',authorizedAt:now.getTime()-3600000,expiresAt:now.getTime()-1}});
 live={...live,essid:'WIFI PHÒNG HỌP',authorized:true};
 expect(await expireTimedGuest(sessionKey(meeting),client)).not.toBe('not-due');
 expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);
});
it('revokes an exemption immediately after approval is removed, despite its future native expiry',async()=>{
 approve();await grant();m.rows.delete(exemptionKeyForScope());
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(client.kickClient).toHaveBeenCalledWith(scope.mac);
});
it('cannot use the automatic grant path after approval was withdrawn',async()=>{
 await expect(authorizeTimedGuest(scope,client,end,async()=>live,true)).rejects.toThrow();expect(client.authorizeGuest).not.toHaveBeenCalled();
});

it('moves a stale exempt ledger to the verified current campaign before revoking, without overwriting a newer generation',async()=>{
 approve();await grant();const old=structuredClone(m.rows.get(sessionKey(scope)).value);m.rows.delete(exemptionKeyForScope());
 const next={...scope,campaignId:'c2',wlanId:'w2',ssid:'Open2'};live.essid='Open2';
 const {retargetExemptSession}=await import('@/lib/network/campaign-sessions');
 const moved=await retargetExemptSession(sessionKey(scope),old,next,async()=>live);expect(moved?.wlanId).toBe('w2');
 expect(await retargetExemptSession(sessionKey(scope),old,{...next,wlanId:'stale'},async()=>live)).toBeNull();
 expect(await expireTimedGuest(sessionKey(scope),client,next)).toBe('revoked');
});
it('clears a previous campaign guest grant on a non-guest SSID without kicking that SSID',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);live.essid='Password';live.is_guest=false;
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(client.kickClient).not.toHaveBeenCalled();
 live.essid='Open';live.is_guest=true;expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(client.kickClient).toHaveBeenCalled();
});
it('forced reset prevents exemption auto-grant but allows a subsequent explicit connect',async()=>{
 approve();await grant();const key=sessionKey(scope);const old=m.rows.get(key);old.value={...old.value,state:'pending',resetRequired:true,expiresAt:0};
 await expect(authorizeTimedGuest(scope,client,end,async()=>live,true)).rejects.toThrow();
 expect(await expireTimedGuest(key,client)).toBe('revoked');
 await grant();expect(m.rows.get(key).value.resetRequired).not.toBe(true);
});
it('does not report reset complete if the controller still lists the guest grant as active',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[{mac:scope.mac,expired:false}]:[live]}));
 await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow();expect(client.kickClient).not.toHaveBeenCalled();expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');
});

it('clears and verifies the AP authorization cache before kicking an expired guest',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);
 client.clearGuestCache=vi.fn(async(_scope:any,_pending:any,check:any)=>{await check();return ['22:33:44:55:66:88'];});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');
 expect(m.rows.get(sessionKey(scope)).value.state).toBe('revoked');
 expect(client.clearGuestCache).toHaveBeenCalledWith(expect.objectContaining({mac:scope.mac}),undefined,expect.any(Function));
 expect(client.clearGuestCache.mock.invocationCallOrder[0]).toBeLessThan(client.kickClient.mock.invocationCallOrder[0]);
 expect(m.rows.get(sessionKey(scope)).value.cachePending).toEqual(['22:33:44:55:66:88']);
 client.clearGuestCache.mockResolvedValue([]);client.unauthorizeGuest.mockClear();client.kickClient.mockClear();
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
 expect(client.clearGuestCache).toHaveBeenLastCalledWith(expect.anything(),['22:33:44:55:66:88'],expect.any(Function));
 expect(client.unauthorizeGuest).not.toHaveBeenCalled();expect(client.kickClient).not.toHaveBeenCalled();
 expect(m.rows.get(sessionKey(scope)).value.cachePending).toEqual([]);
});
it('retains revocation intent if the AP cache cannot be verified',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);client.clearGuestCache=vi.fn().mockRejectedValue(Error('AP cannot be reached'));
 await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow('AP cannot be reached');
 expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');expect(client.kickClient).not.toHaveBeenCalled();
});
it('cleans an offline expired native grant without repeating an invalid unauthorize command',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);live=null;
 client.unauthorizeGuest.mockRejectedValue(Error('guest already expired'));
 client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[{mac:scope.mac,expired:true}]:[]}));
 client.clearGuestCache=vi.fn().mockResolvedValue([]);
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');
 expect(client.unauthorizeGuest).not.toHaveBeenCalled();expect(m.rows.get(sessionKey(scope)).value.state).toBe('waiting');
});
it('still revokes an offline device while its controller grant remains active',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);live=null;let active=true;
 client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[{mac:scope.mac,expired:!active}]:[]}));
 client.unauthorizeGuest.mockImplementation(async()=>{active=false;return true;});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');expect(active).toBe(false);expect(client.unauthorizeGuest).toHaveBeenCalledTimes(1);
});
it('retries only offline AP caches while an already revoked guest is disconnected',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);live=null;client.clearGuestCache=vi.fn().mockResolvedValue(['22:33:44:55:66:88']);
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');client.unauthorizeGuest.mockClear();client.clearGuestCache.mockResolvedValue([]);
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');
 expect(client.unauthorizeGuest).not.toHaveBeenCalled();expect(client.kickClient).not.toHaveBeenCalled();expect(m.rows.get(sessionKey(scope)).value.cachePending).toEqual([]);
});
it('verifies AP caches once for legacy waiting sessions without a cache ledger',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);live=null;await expireTimedGuest(sessionKey(scope),client);
 const record=m.rows.get(sessionKey(scope));delete record.value.cachePending;
 client.clearGuestCache=vi.fn().mockResolvedValue([]);client.unauthorizeGuest.mockClear();
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');expect(client.clearGuestCache).toHaveBeenCalledWith(expect.anything(),undefined,expect.any(Function));
 expect(client.unauthorizeGuest).not.toHaveBeenCalled();
});
async function waitingWithoutController(){
 await grant();vi.setSystemTime(now.getTime()+240*60000);live=null;await expireTimedGuest(sessionKey(scope),client);
 client.unauthorizeGuest.mockClear();client.kickClient.mockClear();return structuredClone(m.rows.get(sessionKey(scope)).value);
}
it('reconnects a verified AP guest missing from controller telemetry once, without changing expiry or reset intent',async()=>{
 const original=await waitingWithoutController();m.rows.get(sessionKey(scope)).value.resetRequired=true;client.reconnectGuest=vi.fn().mockResolvedValue('reconnected');
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
 expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'revoked',expiresAt:original.expiresAt,authorizedAt:original.authorizedAt,resetRequired:true,cachePending:[],revokedAt:Date.now()});
 expect(client.reconnectGuest).toHaveBeenCalledWith(expect.objectContaining({mac:scope.mac,wlanId:scope.wlanId,apMac:scope.apMac}),expect.any(Function));
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');expect(client.reconnectGuest).toHaveBeenCalledTimes(1);expect(client.unauthorizeGuest).not.toHaveBeenCalled();
});
it('retains outstanding AP caches after verified reconnect of a controller-absent waiting guest',async()=>{
 await waitingWithoutController();client.clearGuestCache=vi.fn().mockResolvedValue(['22:33:44:55:66:88']);delete m.rows.get(sessionKey(scope)).value.cachePending;client.reconnectGuest=vi.fn().mockResolvedValue('reconnected');
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'revoked',cachePending:['22:33:44:55:66:88']});
 await expireTimedGuest(sessionKey(scope),client);expect(client.reconnectGuest).toHaveBeenCalledTimes(1);
});
it.each(['offline','skipped'])('keeps an absent controller waiting ledger retryable after AP evidence is %s',async result=>{
 await waitingWithoutController();client.reconnectGuest=vi.fn().mockResolvedValue(result);
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe(result==='offline'?'waiting':'skipped');expect(m.rows.get(sessionKey(scope)).value.state).toBe('waiting');expect(client.reconnectGuest).toHaveBeenCalledTimes(1);
});
it('does not purge caches or reconnect a controller-absent waiting MAC with an unknown active native grant',async()=>{
 await waitingWithoutController();client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[{mac:scope.mac,expired:false}]:[]}));
 delete m.rows.get(sessionKey(scope)).value.cachePending;client.clearGuestCache=vi.fn().mockResolvedValue([]);client.reconnectGuest=vi.fn().mockResolvedValue('reconnected');
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');expect(client.clearGuestCache).not.toHaveBeenCalled();expect(client.reconnectGuest).not.toHaveBeenCalled();expect(client.unauthorizeGuest).not.toHaveBeenCalled();
});
it('retains waiting intent and exposes reconnect stage when AP-only recovery fails',async()=>{
 await waitingWithoutController();client.reconnectGuest=vi.fn().mockRejectedValue(Error('AP-only reconnect failed'));
 await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toMatchObject({message:'AP-only reconnect failed',sessionStage:'reconnect'});expect(m.rows.get(sessionKey(scope)).value.state).toBe('waiting');
});

it('directs a guest grant to the verified AP rather than waiting for the next inform',async()=>{
 let receivedAp:string|undefined;client.authorizeGuest=async(_mac:string,_minutes:number,apMac?:string)=>{receivedAp=apMac;live.authorized=apMac===scope.apMac;return true;};
 await grant();expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');expect(receivedAp).toBe(scope.apMac);
});
it('confirms a delayed AP grant across short requests without sending a second grant',async()=>{
 const {GuestClientPendingError}=await import('@/lib/network/campaign-hotspot-policy');let reads=0,grants=0;client.authorizeGuest=async()=>{grants++;return true;};
 const read=async()=>{live.authorized=++reads>=5;return {...live};};
 for(let i=0;i<4;i++)await expect(authorizeTimedGuest(scope,client,end,read)).rejects.toBeInstanceOf(GuestClientPendingError);
 await authorizeTimedGuest(scope,client,end,read);expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');expect(grants).toBe(1);
});
it('tolerates a transient missing station after the single authorization command',async()=>{
 const {GuestClientPendingError}=await import('@/lib/network/campaign-hotspot-policy');let reads=0;
 const read=async()=>{if(++reads===2)throw new GuestClientPendingError();return live;};
 await expect(authorizeTimedGuest(scope,client,end,read)).rejects.toBeInstanceOf(GuestClientPendingError);
 await authorizeTimedGuest(scope,client,end,read);
 expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');
});

it('keeps a slow accepted grant pending without a server error, duplicate grants, or an extended deadline',async()=>{
 const {GuestClientPendingError}=await import('@/lib/network/campaign-hotspot-policy');let grants=0;
 client.authorizeGuest=async()=>{grants++;return true;};
 await expect(grant()).rejects.toBeInstanceOf(GuestClientPendingError);
 const first=structuredClone(m.rows.get(sessionKey(scope)).value);
 expect(first.authorizationPendingUntil).toBeGreaterThan(Date.now());
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
 vi.setSystemTime(now.getTime()+5000);
 await expect(grant()).rejects.toBeInstanceOf(GuestClientPendingError);
 expect(grants).toBe(1);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(first.expiresAt);
 live.authorized=true;await grant();
 expect(grants).toBe(1);expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBeLessThanOrEqual(first.expiresAt);
},20000);
it('revokes an unconfirmed grant after its confirmation window, while reset bypasses that window',async()=>{
 client.authorizeGuest=async()=>true;await grant().catch(()=>{});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
 const record=m.rows.get(sessionKey(scope));record.value={...record.value,expiresAt:0,resetRequired:true};
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
},20000);
it('uses the current associated AP when expiring a device that roamed after login',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);live.ap_mac='22:33:44:55:66:88';let purgedAp='';
 client.clearGuestCache=async(s:any)=>{purgedAp=s.apMac;return [];};
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(purgedAp).toBe('22:33:44:55:66:88');
});
it('recovers a successful grant after the browser stops polling, without kicking the connected guest',async()=>{
 const original=client.siteRequest;client.siteRequest=async(path:string)=>path==='stat/device'?{data:[{type:'uap',state:1,mac:scope.apMac,ip:'192.168.0.80'}]}:path==='get/setting'?{data:[{key:'mgmt',x_ssh_username:'admin',x_ssh_password:'secret'}]}:original(path);
 m.apRead.mockImplementation(async()=>({mac:scope.apMac,guestAuthorizedMacs:[scope.mac],vap_table:[{id:'w1',essid:'Open',up:true,state:'RUN',sta_table:[{mac:scope.mac,authorized:live.authorized}]}]}));
 client.authorizeGuest=async()=>true;await grant().catch(()=>{});live.authorized=true;vi.setSystemTime(now.getTime()+45001);
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');expect(client.kickClient).not.toHaveBeenCalled();
});

it('uses verified AP reconnect when controller loses the station after revocation',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);
 client.unauthorizeGuest.mockImplementation(async()=>{live=null;return true;});
 client.reconnectGuest=vi.fn().mockResolvedValue('reconnected');
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(client.reconnectGuest).toHaveBeenCalledWith(expect.objectContaining({mac:scope.mac,ssid:scope.ssid}),expect.any(Function));expect(client.kickClient).not.toHaveBeenCalled();
});
it('keeps reset pending when the controller accepts kick but the AP does not disconnect',async()=>{
 await grant();const row=m.rows.get(sessionKey(scope));row.value={...row.value,state:'pending',expiresAt:0,resetRequired:true};
 client.reconnectGuest=vi.fn().mockRejectedValue(Error('AP did not disconnect'));
 await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toMatchObject({message:'AP did not disconnect',sessionStage:'reconnect'});expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
});

const workPolicy=()=>m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:30,workSessionEnabled:true,workSessionEnabledAt:Date.parse('2026-10-29T04:00:00Z')}});
it.each(['timeout','refused'])('never records an accepted native work-session cap after an initial grant is %s',async outcome=>{
 workPolicy();let capAtDispatch:number|undefined;client.authorizeGuest.mockImplementation(async()=>{capAtDispatch=m.rows.get(sessionKey(scope)).value.nativeExpiresAt;if(outcome==='timeout')throw Error('controller timeout');return false;});
 await expect(grant()).rejects.toThrow();expect(capAtDispatch).toBeUndefined();expect(m.rows.get(sessionKey(scope)).value.nativeExpiresAt).toBeUndefined();
});
it('recaps an authorized pending work-session grant after an ambiguous initial RPC instead of assuming acceptance',async()=>{
 workPolicy();client.authorizeGuest.mockRejectedValueOnce(Error('controller timeout'));await grant().catch(()=>{});live.authorized=true;
 await grant();expect(client.authorizeGuest).toHaveBeenCalledTimes(2);expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');
});
it('refuses a grant when slow persistence leaves less than a safe native minute',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();const write=m.upsert.getMockImplementation()!;
 m.upsert.mockImplementationOnce(async(args:any)=>{const row=await write(args);vi.setSystemTime('2026-10-29T05:59:40Z');return row;});
 await expect(grant()).rejects.toThrow();expect(client.authorizeGuest).not.toHaveBeenCalled();
});
it.each(['reset','lease'])('does not persist an accepted native cap after losing its %s fence during dispatch',async fence=>{
 workPolicy();client.authorizeGuest.mockImplementation(async()=>{if(fence==='reset')m.rows.set('campaignHotspot:reset:c1',{value:{version:1,epoch:'new-reset'}});else m.eval.mockResolvedValue(0);return true;});
 await expect(grant()).rejects.toThrow();expect(m.rows.get(sessionKey(scope)).value.nativeExpiresAt).toBeUndefined();
});
it('grants work-session access until 13:00 Vietnam regardless of relative minutes, without extending on reconnect',async()=>{
 workPolicy();await grant();let stored=m.rows.get(sessionKey(scope)).value;
 expect(stored.expiresAt).toBe(Date.parse('2026-10-29T06:00:00Z'));
 expect(client.authorizeGuest).toHaveBeenLastCalledWith(scope.mac,59,scope.apMac);
 vi.setSystemTime('2026-10-29T05:10:00Z');live.authorized=false;await grant();
 expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(stored.expiresAt);
 expect(client.authorizeGuest).toHaveBeenLastCalledWith(scope.mac,49,scope.apMac);
});
it('expires work-session access exactly at 00:59 Vietnam after a worker restart',async()=>{
 vi.setSystemTime('2026-10-29T16:00:00Z');workPolicy();await grant();
 expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(Date.parse('2026-10-29T17:59:00Z'));
 vi.setSystemTime('2026-10-29T17:59:00Z');expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
});
it('caps an existing long native grant when work sessions are enabled and revokes it at the boundary',async()=>{
 await grant();workPolicy();
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
 expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(Date.parse('2026-10-29T06:00:00Z'));
 expect(client.authorizeGuest).toHaveBeenLastCalledWith(scope.mac,59,scope.apMac);
 vi.setSystemTime('2026-10-29T06:00:00Z');expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
});
it('rounds native minutes down with request headroom before the Portal boundary',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();await grant();
 expect(client.authorizeGuest).toHaveBeenLastCalledWith(scope.mac,1,scope.apMac);
 expect(m.rows.get(sessionKey(scope)).value).toMatchObject({expiresAt:Date.parse('2026-10-29T06:00:00Z'),nativeExpiresAt:Date.parse('2026-10-29T05:59:45Z')});
});
it('refuses final-minute authorization rather than granting beyond the Portal deadline',async()=>{
 vi.setSystemTime('2026-10-29T05:59:30Z');workPolicy();await expect(grant()).rejects.toThrow(/13:00/);expect(client.authorizeGuest).not.toHaveBeenCalled();
});
it('does not cap or reset exempt guests under work-session policy',async()=>{
 workPolicy();approve();await grant();vi.setSystemTime('2026-10-29T06:00:00Z');
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
 expect(client.authorizeGuest).toHaveBeenLastCalledWith(scope.mac,1440,scope.apMac);
});
it('retains a durable native-cap retry after a controller timeout during policy activation',async()=>{
 await grant();delete m.rows.get(sessionKey(scope)).value.nativeExpiresAt;workPolicy();client.authorizeGuest.mockRejectedValueOnce(Error('controller timeout'));
 await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow();
 expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(Date.parse('2026-10-29T06:00:00Z'));
 expect(m.rows.get(sessionKey(scope)).value.nativeExpiresAt).toBeUndefined();
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
 expect(m.rows.get(sessionKey(scope)).value.nativeExpiresAt).toBeLessThanOrEqual(Date.parse('2026-10-29T06:00:00Z'));
});
it.each([
 ['2026-10-29T06:00:00Z','2026-10-29T17:59:00Z'],
 ['2026-10-29T17:59:00Z','2026-10-30T06:00:00Z'],
])('starts a fresh work session exactly at boundary %s until %s',async(time,expected)=>{
 vi.setSystemTime(time);workPolicy();await authorizeTimedGuest(scope,client,new Date('2026-11-01T00:00:00Z'),async()=>live);
 expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(Date.parse(expected));
});
it('does not extend the software deadline when reauthorizing an unauthorized guest in the final minute',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();await grant();vi.setSystemTime('2026-10-29T05:59:40Z');live.authorized=false;await expect(grant()).rejects.toThrow();
 expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
 expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(Date.parse('2026-10-29T06:00:00Z'));
});
it('does not dispatch a stale work-session duration after slow durable persistence',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();const write=m.upsert.getMockImplementation()!;
 m.upsert.mockImplementationOnce(async(args:any)=>{const row=await write(args);vi.setSystemTime('2026-10-29T06:00:01Z');return row;});
 await expect(grant()).rejects.toThrow(/13:00/);expect(client.authorizeGuest).not.toHaveBeenCalled();
});
it('rechecks a native cap after a slow controller station read before issuing a new grant',async()=>{
 await grant();vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();client.authorizeGuest.mockClear();
 client.siteRequest.mockImplementation(async()=>{vi.setSystemTime('2026-10-29T05:59:40Z');return {data:[live]};});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(client.authorizeGuest).not.toHaveBeenCalled();
});
it('caps a legacy pending native authorization before confirming it under work-session mode',async()=>{
 client.authorizeGuest.mockImplementation(async()=>true);await grant().catch(()=>{});live.authorized=true;workPolicy();
 await grant();expect(client.authorizeGuest).toHaveBeenCalledTimes(2);
 expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',expiresAt:Date.parse('2026-10-29T06:00:00Z'),nativeExpiresAt:Date.parse('2026-10-29T05:59:15Z')});
});

it('keeps a slow new grant pending and rejects stale success when AP confirmation crosses the boundary',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();let reads=0;
 await expect(authorizeTimedGuest(scope,client,end,async()=>{if(++reads===2)vi.setSystemTime('2026-10-29T06:00:01Z');return live;})).rejects.toMatchObject({status:403});
 expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'pending',expiresAt:Date.parse('2026-10-29T06:00:00Z')});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
});
it('rejects stale pending confirmation if its initial AP read crosses a reset boundary',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();client.authorizeGuest.mockImplementation(async()=>true);await grant().catch(()=>{});
 await expect(authorizeTimedGuest(scope,client,end,async()=>{vi.setSystemTime('2026-10-29T06:00:01Z');live.authorized=true;return live;})).rejects.toMatchObject({status:403});
 expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
});
it('rejects stale continuing authorization after a slow AP read, without issuing a new-period grant',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();await grant();
 await expect(authorizeTimedGuest(scope,client,end,async()=>{vi.setSystemTime('2026-10-29T06:00:01Z');return live;})).rejects.toMatchObject({status:403});
 expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(Date.parse('2026-10-29T06:00:00Z'));expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
});
it('does not accept native readback after a manual reset changes the work-session epoch',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();let reads=0;
 await expect(authorizeTimedGuest(scope,client,end,async()=>{if(++reads===2)m.rows.set('campaignHotspot:reset:c1',{value:{version:1,epoch:'new-reset'}});return live;})).rejects.toMatchObject({status:403});
 expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
});
it('revokes a pending work-session grant if worker confirmation crosses its software deadline',async()=>{
 vi.setSystemTime('2026-10-29T05:58:30Z');workPolicy();client.authorizeGuest.mockImplementation(async()=>true);await grant().catch(()=>{});
 live.authorized=true;vi.setSystemTime('2026-10-29T05:59:30Z');let stationReads=0;
 client.siteRequest.mockImplementation(async(path:string)=>{if(path==='stat/sta'&&++stationReads===2)vi.setSystemTime('2026-10-29T06:00:01Z');return {data:[live]};});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(client.kickClient).toHaveBeenCalledWith(scope.mac);
});
it('does not let an old expiry sweep revoke a newer same-scope pending grant',async()=>{
 await grant();const snapshot=structuredClone(m.rows.get(sessionKey(scope)).value);
 m.rows.get(sessionKey(scope)).value={...snapshot,state:'pending',authorizedAt:snapshot.authorizedAt+1000,expiresAt:Date.now()+60000,resetRequired:true};
 expect(await expireTimedGuest(sessionKey(scope),client,snapshot)).toBe('not-due');expect(client.unauthorizeGuest).not.toHaveBeenCalled();
});
it('keeps a stale controller association retryable when the AP confirms it is offline',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);client.reconnectGuest=vi.fn().mockResolvedValue('offline');
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('waiting');expect(m.rows.get(sessionKey(scope)).value.state).toBe('waiting');
});
it('rejects and revokes a native grant whose controller end exceeds the Portal deadline',async()=>{
 workPolicy();client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[{mac:scope.mac,expired:false,end:Date.parse('2026-10-29T07:00:00Z')/1000}]:[live]}));
 await expect(grant()).rejects.toThrow();expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
});
it('bounds repeated native revoke failures, persists the reason, and reconciles after backoff',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);client.unauthorizeGuest.mockRejectedValue(Error('controller timeout'));
 for(let i=0;i<3;i++)await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow();
 expect(m.rows.get(sessionKey(scope)).value).toMatchObject({retryAttempts:3,retryAt:Date.now()+60000,lastFailureReason:'controller-timeout'});
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');expect(client.unauthorizeGuest).toHaveBeenCalledTimes(3);
 vi.setSystemTime(Date.now()+60000);client.unauthorizeGuest.mockImplementation(async()=>{live.authorized=false;return true;});expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');
});
it('revokes a native grant when the controller exceeds the reserved dispatch budget',async()=>{
 workPolicy();client.authorizeGuest.mockImplementation(async()=>{vi.setSystemTime(Date.now()+16000);live.authorized=true;return true;});
 await expect(grant()).rejects.toThrow();expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
});
it('supports a one-minute relative policy using the actual native end without extending it on repeat',async()=>{
 m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:1}});const nativeEnd=Date.now()+61000;
 client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/guest'?[{mac:scope.mac,expired:false,end:nativeEnd/1000}]:[live]}));
 await grant();expect(client.authorizeGuest).toHaveBeenCalledWith(scope.mac,1,scope.apMac);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(nativeEnd);
 vi.setSystemTime(Date.now()+10000);await grant();expect(client.authorizeGuest).toHaveBeenCalledTimes(1);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(nativeEnd);
});
it('keeps an initial relative grant pending until native absolute expiry can be read',async()=>{
 client.siteRequest.mockResolvedValue({data:[]});await expect(grant()).rejects.toThrow();expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
});
it('fences a same-millisecond snapshot when its authorization Reset epoch has changed',async()=>{
 const snapshot={...scope,version:1,state:'pending' as const,authorizedAt:Date.now(),expiresAt:0,resetRequired:true,authorizationResetEpoch:'old'};
 m.rows.set(sessionKey(scope),{value:{...snapshot,authorizationResetEpoch:'new'}});
 expect(await expireTimedGuest(sessionKey(scope),client,snapshot)).toBe('not-due');expect(client.unauthorizeGuest).not.toHaveBeenCalled();
});
it('does not write retry metadata into a same-millisecond replacement Reset generation',async()=>{
 await grant();vi.setSystemTime(now.getTime()+240*60000);const original=structuredClone(m.rows.get(sessionKey(scope)).value);
 const replacement={...original,authorizationResetEpoch:'new-generation'};
 client.unauthorizeGuest.mockImplementation(async()=>{m.rows.set(sessionKey(scope),{value:replacement});throw Error('controller timeout');});
 await expect(expireTimedGuest(sessionKey(scope),client)).rejects.toThrow();expect(m.rows.get(sessionKey(scope)).value).toEqual(replacement);
});
it('repairs an active grant denied by the current AP instead of redirecting on stale controller authorization',async()=>{
 await grant();const original={...m.rows.get(sessionKey(scope)).value};client.authorizeGuest.mockClear();
 let apAuthorized=false;
 client.authorizeGuest.mockImplementation(async()=>{apAuthorized=true;return true;});
 const read=vi.fn(async(confirmOnAp?:boolean)=>({...live,authorized:confirmOnAp?apAuthorized:true}));
 await authorizeTimedGuest(scope,client,end,read);
 expect(read).toHaveBeenNthCalledWith(1,true);
 expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
 expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',authorizedAt:original.authorizedAt,expiresAt:original.expiresAt});
});
it.each(['relative','work','exempt'])('clears the pending authorization window immediately after AP confirmation for %s sessions',async mode=>{
 if(mode==='work')workPolicy();if(mode==='exempt')approve();
 await grant();const s=m.rows.get(sessionKey(scope)).value;expect(s.state).toBe('active');expect(s.authorizationPendingUntil).toBe(0);
});
it('clears pending metadata when a later connect request confirms the same grant',async()=>{
 client.authorizeGuest=vi.fn().mockResolvedValue(true);
 await expect(grant()).rejects.toThrow();const pending=m.rows.get(sessionKey(scope)).value;expect(pending.state).toBe('pending');expect(pending.authorizationPendingUntil).toBeGreaterThan(Date.now());
 live.authorized=true;await grant();expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',authorizationPendingUntil:0});expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
});
it('repairs legacy active pending metadata only after fresh AP confirmation without extending or regranting',async()=>{
 await grant();const s=m.rows.get(sessionKey(scope)).value,deadline=s.expiresAt;s.authorizationPendingUntil=Date.now()+45000;client.authorizeGuest.mockClear();
 await grant();expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',authorizationPendingUntil:0,expiresAt:deadline});expect(client.authorizeGuest).not.toHaveBeenCalled();
});
it('lets the first CAPPORT poll immediately report uncaptive after a confirmed login',async()=>{
 const {capportState}=await import('@/lib/network/capport');const {readSessionPolicyConfig}=await import('@/lib/network/campaign-session-policy');
 await grant();const s=m.rows.get(sessionKey(scope)).value;
 expect(capportState({scope,campaignEnd:end.getTime(),controllerAuthorized:true,apAuthorized:true,session:s,policy:readSessionPolicyConfig(undefined),resetEpoch:'',resetAt:null,exempt:false,nativeEnd:s.nativeExpiresAt},Date.now())).toMatchObject({captive:false,'seconds-remaining':expect.any(Number)});
});
it('runs native revoke and cache cleanup inside the verified disconnect window',async()=>{
 await grant();vi.setSystemTime(now.getTime()+241*60000);let held=false;const order:string[]=[];
 client.resetGuestWithPulse=async(_scope:any,revoke:()=>Promise<void>)=>{held=true;order.push('block');try{await revoke();}finally{held=false;order.push('unblock');}};
 client.unauthorizeGuest.mockImplementation(async()=>{expect(held).toBe(true);order.push('revoke');live.authorized=false;return true;});
 client.clearGuestCache=async()=>{expect(held).toBe(true);order.push('cache');return [];};
 client.reconnectGuest=async()=>{expect(held).toBe(false);order.push('verify');return 'reconnected';};
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(order).toEqual(['block','revoke','cache','unblock','verify']);
});
it('waits for a lagging native revoke readback before reconnecting',async()=>{
 await grant();vi.setSystemTime(now.getTime()+241*60000);const original=client.siteRequest.getMockImplementation();let lag=1;
 client.siteRequest.mockImplementation(async(path:string)=>{if(path==='stat/guest'&&client.unauthorizeGuest.mock.calls.length&&lag-->0)return {data:[{mac:scope.mac,expired:false}]};return original(path);});
 client.reconnectGuest=vi.fn().mockResolvedValue('reconnected');expect(await expireTimedGuest(sessionKey(scope),client)).toBe('revoked');expect(client.unauthorizeGuest).toHaveBeenCalledTimes(1);
});

it('retries an accepted but unapplied post-reset grant within the original consent deadline',async()=>{
 workPolicy();client.authorizeGuest.mockResolvedValue(true);await grant().catch(()=>{});const original=structuredClone(m.rows.get(sessionKey(scope)).value);
 vi.setSystemTime(now.getTime()+10001);client.authorizeGuest.mockImplementation(async()=>{live.authorized=true;return true;});
 await grant();expect(client.authorizeGuest).toHaveBeenCalledTimes(2);expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',authorizedAt:original.authorizedAt,expiresAt:original.expiresAt,authorizationPendingUntil:0});
 expect(client.authorizeGuest.mock.calls[1][1]).toBeLessThanOrEqual(client.authorizeGuest.mock.calls[0][1]);
});
it('bounds unapplied native authorization retries across repeated requests and process restarts',async()=>{
 workPolicy();client.authorizeGuest.mockResolvedValue(true);await grant().catch(()=>{});const original=structuredClone(m.rows.get(sessionKey(scope)).value);
 for(const ms of [10001,10002,20002,30003,40004]){vi.setSystemTime(now.getTime()+ms);await grant().catch(()=>{});}
 expect(client.authorizeGuest).toHaveBeenCalledTimes(3);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(original.expiresAt);expect(m.rows.get(sessionKey(scope)).value.authorizationPendingUntil).toBe(original.authorizationPendingUntil);
});
it('retries an ambiguous native timeout without creating a new consent or extending its pending window',async()=>{
 workPolicy();client.authorizeGuest.mockRejectedValueOnce(Error('timeout'));await grant().catch(()=>{});const original=structuredClone(m.rows.get(sessionKey(scope)).value);
 vi.setSystemTime(now.getTime()+10001);await grant();expect(client.authorizeGuest).toHaveBeenCalledTimes(2);expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',authorizedAt:original.authorizedAt,expiresAt:original.expiresAt});
});
it('keeps the cooldown and allows another bounded attempt after the original confirmation window',async()=>{
 workPolicy();client.authorizeGuest.mockResolvedValue(true);await grant().catch(()=>{});
 vi.setSystemTime(now.getTime()+9999);await grant().catch(()=>{});expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
 const original=structuredClone(m.rows.get(sessionKey(scope)).value);vi.setSystemTime(now.getTime()+45001);await expect(grant()).rejects.toMatchObject({status:409});expect(client.authorizeGuest).toHaveBeenCalledTimes(2);expect(m.rows.get(sessionKey(scope)).value).toMatchObject({authorizedAt:original.authorizedAt,expiresAt:original.expiresAt});
});
it('never reuses pending authorization across a reset epoch',async()=>{
 workPolicy();client.authorizeGuest.mockResolvedValue(true);await grant().catch(()=>{});const pending=m.rows.get(sessionKey(scope)).value;
 vi.setSystemTime(now.getTime()+10001);
 await expect(authorizeTimedGuest(scope,client,end,async()=>live,false,'stale-epoch')).rejects.toMatchObject({status:403});
 expect(client.authorizeGuest).toHaveBeenCalledTimes(1);expect(m.rows.get(sessionKey(scope)).value.authorizedAt).toBe(pending.authorizedAt);
});
it('revokes an overlong native grant returned during a retry',async()=>{
 workPolicy();client.authorizeGuest.mockResolvedValue(true);await grant().catch(()=>{});const expires=m.rows.get(sessionKey(scope)).value.expiresAt;
 vi.setSystemTime(now.getTime()+10001);client.siteRequest.mockResolvedValue({data:[{mac:scope.mac,expired:false,end:(expires+60000)/1000}]});
 await expect(grant()).rejects.toMatchObject({status:502});expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
});
it('preserves the original consent when retrying a relative-duration native delivery',async()=>{
 client.authorizeGuest.mockResolvedValue(true);await grant().catch(()=>{});const original=structuredClone(m.rows.get(sessionKey(scope)).value);
 vi.setSystemTime(now.getTime()+10001);client.authorizeGuest.mockImplementation(async()=>{live.authorized=true;return true;});await grant();
 expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',authorizedAt:original.authorizedAt});expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBeLessThanOrEqual(original.expiresAt);
});
it('undoes a retry grant if a reset starts while UniFi is handling it',async()=>{
 workPolicy();client.authorizeGuest.mockResolvedValue(true);await grant().catch(()=>{});vi.setSystemTime(now.getTime()+10001);
 client.authorizeGuest.mockImplementation(async()=>{m.rows.set('campaignHotspot:reset:c1',{value:{version:1,epoch:'reset-during-retry'}});return true;});
 await expect(grant()).rejects.toMatchObject({status:403});expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(m.rows.get(sessionKey(scope)).value.state).toBe('pending');
});
it('re-authenticates a guest who leaves at noon and returns at 13:02 without an old expiry job revoking the new period',async()=>{
 workPolicy();await grant();const key=sessionKey(scope),morning=structuredClone(m.rows.get(key).value);
 client.reconnectGuest=vi.fn().mockResolvedValue('offline');const station=live;live=null;vi.setSystemTime('2026-10-29T06:00:00Z');
 expect(await expireTimedGuest(key,client,morning)).toBe('waiting');const queued=structuredClone(m.rows.get(key).value);
 vi.setSystemTime('2026-10-29T06:02:00Z');live={...station,authorized:false,ap_mac:'22:33:44:55:66:88'};
 await authorizeTimedGuest({...scope,apMac:live.ap_mac},client,end,async()=>live);const afternoon=structuredClone(m.rows.get(key).value);
 expect(afternoon).toMatchObject({state:'active',authorizedAt:Date.parse('2026-10-29T06:02:00Z'),authorizationPendingUntil:0});expect(afternoon.expiresAt).toBe(Date.parse('2026-10-29T17:59:00Z'));
 client.unauthorizeGuest.mockClear();client.reconnectGuest.mockClear();
 expect(await expireTimedGuest(key,client,morning)).toBe('not-due');expect(await expireTimedGuest(key,client,queued)).toBe('not-due');
 expect(client.unauthorizeGuest).not.toHaveBeenCalled();expect(client.reconnectGuest).not.toHaveBeenCalled();expect(client.kickClient).not.toHaveBeenCalled();expect(m.rows.get(key).value).toEqual(afternoon);
});

it('allows another explicit connection after an exhausted pending window without extending its consent deadline',async()=>{
 const original={...scope,version:1,state:'pending',authorizedAt:Date.now()-60000,expiresAt:Date.now()+29*60000,authorizationPendingUntil:Date.now()-1,authorizationAttempts:3,authorizationLastSentAt:Date.now()-30000,authorizationResetEpoch:'',nativeExpiresAt:Date.now()+29*60000};
 m.rows.set(sessionKey(scope),{key:sessionKey(scope),value:original});
 await grant();
 expect(client.authorizeGuest).toHaveBeenCalledTimes(1);
 const next=m.rows.get(sessionKey(scope)).value;
 expect(next).toMatchObject({state:'active',authorizedAt:original.authorizedAt,expiresAt:original.expiresAt});
 expect(next.nativeExpiresAt).toBeLessThanOrEqual(original.expiresAt);
});

it('recovers an expired relative-grant intent whose native response was never confirmed',async()=>{
 client.authorizeGuest.mockRejectedValueOnce(Error('offline'));await grant().catch(()=>{});
 const original=structuredClone(m.rows.get(sessionKey(scope)).value);expect(original.relativeGrantPending).toBe(true);
 vi.setSystemTime(now.getTime()+45001);client.authorizeGuest.mockImplementation(async()=>{live.authorized=true;return true;});
 await grant();expect(m.rows.get(sessionKey(scope)).value).toMatchObject({state:'active',authorizedAt:original.authorizedAt,expiresAt:original.expiresAt});
 expect(client.authorizeGuest).toHaveBeenCalledTimes(2);
});

it('never reports a legacy pending record as active merely because the AP is already open',async()=>{
 const value={...scope,version:1,state:'pending',authorizedAt:Date.now()-60000,expiresAt:Date.now()+29*60000,nativeExpiresAt:Date.now()+29*60000};
 m.rows.set(sessionKey(scope),{key:sessionKey(scope),value});live.authorized=true;
 await grant();expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');
});

it('keeps a rolling device online across13:00 until its own slot and gives native precision a bounded delivery allowance',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_STARTED_AT','2026-11-09T03:00:00Z');
 const before=Date.UTC(2026,10,9,5,0),base=Date.UTC(2026,10,9,6,0);vi.setSystemTime(before);
 m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:before-1000}});
 try{
  await authorizeTimedGuest(scope,client,new Date(before+86400000),async()=>live);const stored=structuredClone(m.rows.get(sessionKey(scope)).value);
  expect(stored.workResetAt).toBeGreaterThanOrEqual(base+120000);expect(stored.workResetNativeReady).toBe(true);
  const nativeUpper=stored.nativeExpiresAt;expect(nativeUpper).toBeGreaterThan(stored.expiresAt);expect(nativeUpper).toBeLessThanOrEqual(stored.expiresAt+180000);
  vi.setSystemTime(base+1000);await authorizeTimedGuest(scope,client,new Date(before+86400000),async()=>live);expect(client.authorizeGuest).toHaveBeenCalledTimes(1);expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');
 }finally{vi.unstubAllEnvs();}
});

it('migrates a legacy work cutoff to its stable device slot only with fresh forwarding evidence and never renews consent',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_STARTED_AT','2026-11-09T03:00:00Z');
 const before=Date.UTC(2026,10,9,5,0),base=Date.UTC(2026,10,9,6,0);vi.setSystemTime(before);
 const key=sessionKey(scope),original={...scope,version:1,state:'active',authorizedAt:before-3600000,expiresAt:base,nativeExpiresAt:base-10000,authorizationResetEpoch:'w-'+(before-7200000)+'-'+Date.UTC(2026,10,8,17,59)};
 m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:before-7200000}});m.rows.set(key,{key,value:original});live.authorized=true;
 const {adoptRollingWorkSession}=await import('@/lib/network/campaign-sessions');const fresh=vi.fn(async()=>({...live}));
 try{
  await expect(adoptRollingWorkSession(key,scope,client,new Date(before+86400000),fresh)).resolves.toBe('adopted');
  const value=m.rows.get(key).value;expect(value.expiresAt).toBeGreaterThan(base);expect(value.authorizedAt).toBe(original.authorizedAt);expect(value.workResetNativeReady).toBe(true);
  const calls=client.authorizeGuest.mock.calls.length;await adoptRollingWorkSession(key,scope,client,new Date(before+86400000),fresh);expect(client.authorizeGuest.mock.calls.length).toBe(calls);
  m.rows.set(key,{key,value:original});fresh.mockResolvedValueOnce({...live,authorized:false});await expect(adoptRollingWorkSession(key,scope,client,new Date(before+86400000),fresh)).resolves.toBe('ineligible');expect(m.rows.get(key).value).toEqual(original);
 }finally{vi.unstubAllEnvs();}
});

it('keeps accepted pending consent for backend recovery after the browser wait ends',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');
 try{client.authorizeGuest.mockRejectedValueOnce(Error('delivery timeout'));await expect(grant()).rejects.toThrow();vi.setSystemTime(now.getTime()+60000);
 expect(await expireTimedGuest(sessionKey(scope),client)).toBe('not-due');expect(client.unauthorizeGuest).not.toHaveBeenCalled();
 }finally{vi.unstubAllEnvs();}
});
it('retains queued access until selected and then resets only that durable generation',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_STARTED_AT','2026-10-29T04:00:00Z');
 try{const t=Date.UTC(2026,9,29,5);vi.setSystemTime(t);m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:t-3600000}});
 await grant();const stored=structuredClone(m.rows.get(sessionKey(scope)).value);
 expect(stored.workResetQueueVersion).toBe(1);expect(stored.workResetAt).toBe(Date.UTC(2026,9,29,6));expect(stored.expiresAt).toBeGreaterThan(stored.workResetAt+3*3600000);
 vi.setSystemTime(stored.workResetAt+2*3600000);
 expect(stored.expiresAt).toBeGreaterThan(Date.now());
 expect(await expireTimedGuest(sessionKey(scope),client,stored)).toBe('revoked');expect(client.unauthorizeGuest).toHaveBeenCalledOnce();
 expect(m.rows.get(sessionKey(scope)).value.resetBoundaryAt).toBe(stored.workResetAt);
 }finally{vi.unstubAllEnvs();}
});

it('never uses a stale background consent snapshot to regrant a newer revoked generation',async()=>{
 await grant();const key=sessionKey(scope),snapshot={...m.rows.get(key).value,state:'pending',authorizationPendingUntil:Date.now()-1};
 m.rows.set(key,{key,value:{...snapshot,state:'revoked',expiresAt:0}});client.authorizeGuest.mockClear();
 await authorizeTimedGuest(scope,client,end,async()=>live,false,snapshot.authorizationResetEpoch,snapshot);expect(client.authorizeGuest).not.toHaveBeenCalled();
});

it('renews access for a delayed queue without moving consent or its original reset boundary',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_STARTED_AT','2026-10-29T04:00:00Z');
 try{m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.now()-3600000}});
 const campaignEnd=new Date(now.getTime()+3*86400000);await authorizeTimedGuest(scope,client,campaignEnd,async()=>live);const key=sessionKey(scope),initial=structuredClone(m.rows.get(key).value);
 vi.setSystemTime(initial.expiresAt-20*60000);const {adoptRollingWorkSession}=await import('@/lib/network/campaign-sessions');
 expect(await adoptRollingWorkSession(key,scope,client,campaignEnd,async()=>live)).toBe('adopted');const renewed=m.rows.get(key).value;
 expect(renewed.authorizedAt).toBe(initial.authorizedAt);expect(renewed.workResetAt).toBe(initial.workResetAt);expect(renewed.authorizationResetEpoch).toBe(initial.authorizationResetEpoch);expect(renewed.expiresAt).toBe(Date.now()+86400000);expect(renewed.nativeExpiresAt).toBeLessThanOrEqual(renewed.expiresAt);
 }finally{vi.unstubAllEnvs();}
});

it('converts an existing fixed-slot consent when regranting it on the new drain policy',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_STARTED_AT','2026-10-29T04:00:00Z');
 try{m.rows.set(sessionPolicyKey('c1'),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.now()-3600000}});
 await grant();const initial=structuredClone(m.rows.get(sessionKey(scope)).value);vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');live.authorized=false;await grant();const updated=m.rows.get(sessionKey(scope)).value;
 expect(updated.workResetAt).toBe(Date.UTC(2026,9,29,6));expect(updated.workResetQueueVersion).toBe(1);expect(updated.expiresAt).toBe(end.getTime());expect(updated.authorizedAt).toBe(initial.authorizedAt);
 }finally{vi.unstubAllEnvs();}
});

it('a delayed durable job keeps the click time and reduces the native grant rather than renewing consent',async()=>{
 const acceptedAt=now.getTime()-120000;
 await authorizeTimedGuest(scope,client,end,async()=>live,false,undefined,undefined,acceptedAt);
 const value=m.rows.get(sessionKey(scope)).value;
 expect(value.authorizedAt).toBe(acceptedAt);expect(value.expiresAt).toBeLessThanOrEqual(acceptedAt+240*60000+15000);
 expect(client.authorizeGuest).toHaveBeenCalledWith(scope.mac,238,scope.apMac);
});
it('rechecks its MAC lease after a durable grant guard waits for DHCP',async()=>{
 await expect(authorizeTimedGuest(scope,client,end,async()=>live,false,undefined,undefined,now.getTime(),async()=>{m.eval.mockResolvedValue(0);})).rejects.toThrow();
 expect(client.authorizeGuest).not.toHaveBeenCalled();
});

it('assigns a redirect only after actual grant proof and reuses the original consent on repeated clicks',async()=>{
 const completed:any[]=[];const onAuthorized=async(value:any)=>{completed.push(value);};
 await authorizeTimedGuest(scope,client,end,async()=>live,false,undefined,undefined,undefined,undefined,onAuthorized);
 expect(completed).toHaveLength(1);expect(completed[0].state).toBe('active');
 const started=completed[0].authorizedAt;vi.setSystemTime(now.getTime()+60000);
 await authorizeTimedGuest(scope,client,end,async()=>live,false,undefined,undefined,undefined,undefined,onAuthorized);
 expect(completed).toHaveLength(2);expect(completed[1].authorizedAt).toBe(started);
});
it('does not assign a redirect while AP authorization is pending or refused',async()=>{
 const completed:any[]=[];client.authorizeGuest.mockResolvedValue(true);
 await expect(authorizeTimedGuest(scope,client,end,async()=>live,false,undefined,undefined,undefined,undefined,async v=>{completed.push(v);})).rejects.toThrow();
 expect(completed).toHaveLength(0);
});
