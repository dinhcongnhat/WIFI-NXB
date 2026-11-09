import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const store=vi.hoisted(()=>new Map<string,any>());
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{
 findUnique:async({where}:any)=>store.get(where.key)??null,
 upsert:async({where,create,update}:any)=>{const row={key:where.key,value:store.has(where.key)?update.value:create.value};store.set(where.key,row);return row;},
 updateMany:async({where,data}:any)=>{const r=store.get(where.key);if(r&&r.value.opId===where.AND[0].value.equals&&r.value.status==='blocking'){store.set(where.key,{...r,value:data.value});return {count:1};}return {count:0};},
 findMany:async({where}:any)=>Array.from(store.values()).filter(r=>r.key.startsWith(where.key.startsWith)),
}}}));
import {pulseUniFiGuest,recoverGuestPulses} from '@/lib/network/unifi-guest-pulse';
const scope={connectionId:'conn',site:'default',campaignId:'c',wlanId:'w',ssid:'NXBST-2026',mac:'e2:d7:1e:a5:60:95',apMac:'a4:f8:ff:32:b7:db',expiresAt:2000};
let blocked=false,native=false,foreign=false,preblocked=false,failBlock=false,failUnblock=false,events:string[];
const client=()=>({siteRequest:async(path:string)=>({data:path==='rest/user'?[{mac:scope.mac,blocked:blocked||preblocked}]:path==='stat/guest'?(native?[{mac:scope.mac,expired:false}]:[]):path==='stat/sta'?(foreign?[{mac:scope.mac,essid:'Other',is_wired:false}]:[]):[]}),
 blockClient:async()=>{events.push('block');blocked=true;if(failBlock)throw Error('block timeout');return true;},
 unblockClient:async()=>{events.push('unblock');if(failUnblock)throw Error('offline');blocked=false;return true;}});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(3000);process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='1970-01-01T00:00:01.000Z';store.clear();blocked=false;native=false;foreign=false;preblocked=false;failBlock=false;failUnblock=false;events=[];});
afterEach(()=>{vi.useRealTimers();delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;});
it('holds expired client disconnected for eight seconds and verifies release',async()=>{const task=pulseUniFiGuest(client(),scope,async()=>{});await vi.advanceTimersByTimeAsync(7999);expect(blocked).toBe(true);await vi.advanceTimersByTimeAsync(1);expect(await task).toBe(true);expect(blocked).toBe(false);expect(events).toEqual(['block','unblock']);});
it.each([{expiresAt:999},{expiresAt:4000},{expiresAt:2000,accessMode:'exempt'}])('does not pulse pre-rollout, current, or exempt sessions %j',async extra=>{expect(await pulseUniFiGuest(client(),{...scope,...extra},async()=>{})).toBe(false);expect(events).toEqual([]);});
it('does not pulse without an explicit rollout cutoff',async()=>{delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;expect(await pulseUniFiGuest(client(),scope,async()=>{})).toBe(false);expect(events).toEqual([]);});
it('never removes a preexisting administrative block',async()=>{preblocked=true;await expect(pulseUniFiGuest(client(),scope,async()=>{})).rejects.toThrow();expect(events).toEqual([]);});
it('refuses to block a new active native grant',async()=>{native=true;await expect(pulseUniFiGuest(client(),scope,async()=>{})).rejects.toThrow();expect(events).toEqual([]);});
it('refuses to block a station that moved to another SSID',async()=>{foreign=true;await expect(pulseUniFiGuest(client(),scope,async()=>{})).rejects.toThrow();expect(events).toEqual([]);});
it('unblocks even if block acknowledgement times out',async()=>{failBlock=true;await expect(pulseUniFiGuest(client(),scope,async()=>{})).rejects.toThrow('block timeout');expect(blocked).toBe(false);expect(events).toEqual(['block','unblock']);});
it('retains durable recovery intent when unblock fails and recovers after restart',async()=>{failUnblock=true;const task=pulseUniFiGuest(client(),scope,async()=>{}).catch(e=>e);await vi.advanceTimersByTimeAsync(8000);expect(await task).toBeInstanceOf(Error);expect(blocked).toBe(true);failUnblock=false;await vi.advanceTimersByTimeAsync(2000);await recoverGuestPulses(async()=>client());expect(blocked).toBe(false);expect(Array.from(store.values())[0].value.status).toBe('done');});
it('does not repeat a completed pulse for the same session generation',async()=>{const task=pulseUniFiGuest(client(),scope,async()=>{});await vi.advanceTimersByTimeAsync(8000);await task;expect(await pulseUniFiGuest(client(),scope,async()=>{})).toBe(true);expect(events).toEqual(['block','unblock']);});
it('checks the session lease before block but still releases after losing it',async()=>{let checks=0;const task=pulseUniFiGuest(client(),scope,async()=>{checks++;if(checks>1)throw Error('lost');}).catch(e=>e);await vi.advanceTimersByTimeAsync(8000);await task;expect(blocked).toBe(false);});
it('still pulses a newly expired generation delayed in the boundary queue',async()=>{vi.setSystemTime(300000);const task=pulseUniFiGuest(client(),scope,async()=>{});await vi.advanceTimersByTimeAsync(8000);expect(await task).toBe(true);expect(blocked).toBe(false);});
it('leaves grants and DHCP untouched throughout recovery',async()=>{const task=pulseUniFiGuest(client(),scope,async()=>{});await vi.advanceTimersByTimeAsync(8000);await task;await recoverGuestPulses(async()=>{throw Error('No recovery should be needed');});expect(events).toEqual(['block','unblock']);});
it('retries a pulse that was safely released before the eight-second hold completed',async()=>{failBlock=true;await expect(pulseUniFiGuest(client(),scope,async()=>{})).rejects.toThrow();failBlock=false;const retry=pulseUniFiGuest(client(),scope,async()=>{});await vi.advanceTimersByTimeAsync(7999);expect(blocked).toBe(true);await vi.advanceTimersByTimeAsync(1);expect(await retry).toBe(true);expect(events).toEqual(['block','unblock','block','unblock']);});
it('blocks before native revoke and releases only after revoke readback and the hold',async()=>{
 const c=client();c.siteRequest=async(path:string)=>({data:path==='rest/user'?[{mac:scope.mac,blocked}]:path==='stat/guest'?(native?[{mac:scope.mac,expired:false,start:1,end:60}]:[]):[]});native=true;
 const revoke=async()=>{expect(blocked).toBe(true);events.push('revoke');native=false;};
 const task=pulseUniFiGuest(c,{...scope,authorizedAt:1000,nativeExpiresAt:60000},async()=>{},undefined,{whileBlocked:revoke,association:{apMac:scope.apMac,uptime:100,observedAt:3000},holdMs:10000});
 await vi.advanceTimersByTimeAsync(9999);expect(blocked).toBe(true);await vi.advanceTimersByTimeAsync(1);expect(await task).toBe(true);expect(events).toEqual(['block','revoke','unblock']);
});
it('does not let an atomic reset revoke a different new native grant',async()=>{
 native=true;let ran=false;await expect(pulseUniFiGuest(client(),{...scope,authorizedAt:1000,nativeExpiresAt:60000},async()=>{},undefined,{whileBlocked:async()=>{ran=true;}})).rejects.toThrow();expect(ran).toBe(false);expect(events).toEqual([]);
});
it('releases a deferred scheduled reset from its durable deadline without holding the expiry worker',async()=>{
 const task=pulseUniFiGuest(client(),scope,async()=>{},undefined,{deferRelease:true,holdMs:10000});
 await vi.advanceTimersByTimeAsync(1);expect(await task).toBe(true);expect(blocked).toBe(true);expect(events).toEqual(['block']);
 await vi.advanceTimersByTimeAsync(9998);await recoverGuestPulses(async()=>client());expect(blocked).toBe(true);
 await vi.advanceTimersByTimeAsync(2);await recoverGuestPulses(async()=>client());expect(blocked).toBe(false);expect(events).toEqual(['block','unblock']);
});

it('owns the native grant delivered by roaming or adoption without changing the original consent time',async()=>{
 native=true;const c=client();c.siteRequest=async(path:string)=>({data:path==='rest/user'?[{mac:scope.mac,blocked}]:path==='stat/guest'?(native?[{mac:scope.mac,expired:false,start:100,end:600}]:[]):[]});
 vi.setSystemTime(200000);const revoke=vi.fn(async()=>{native=false;});
 const task=pulseUniFiGuest(c,{...scope,authorizedAt:1,nativeAuthorizedAt:100000,nativeExpiresAt:600000} as any,async()=>{},undefined,{whileBlocked:revoke,deferRelease:true});
 await expect(task).resolves.toBe(true);expect(revoke).toHaveBeenCalledTimes(1);expect(blocked).toBe(true);
 await vi.advanceTimersByTimeAsync(8000);await recoverGuestPulses(async()=>c);expect(blocked).toBe(false);
});
