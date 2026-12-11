import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import * as reset from '@/lib/network/campaign-reset-policy';
import {nativeWorkSessionDeadline,hasWorkSessionNativeCap,nextWorkSessionBoundary,workSessionDeadline,needsRollingWorkAdoption} from '@/lib/network/campaign-session-policy';
const a='02:11:22:33:44:01',b='02:11:22:33:44:02',enabledAt=Date.UTC(2026,10,3,1),base=Date.UTC(2026,10,10,6);
const rows=new Map<string,any>();
const db={systemSetting:{findUnique:vi.fn(async({where}:any)=>rows.has(where.key)?{key:where.key,value:structuredClone(rows.get(where.key))}:null),upsert:vi.fn(async({where,create,update}:any)=>{const value=rows.has(where.key)?update.value:create.value;rows.set(where.key,structuredClone(value));return {key:where.key,value};})}};
const policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:enabledAt};
beforeEach(()=>{vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','360');vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(Date.UTC(2026,10,9,11,31));rows.clear();vi.clearAllMocks();rows.set('campaignHotspot:sessionPolicy:c',policy);vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_STARTED_AT','2026-11-09T11:31:00Z');});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
it('retains all existing work epochs at rollout and does not invalidate every client at13:00',async()=>{
 const before=await reset.campaignResetEpoch(db,'c',a);vi.setSystemTime(base+60000);
 expect(await reset.campaignResetEpoch(db,'c',a)).toBe(before);expect(await reset.campaignResetEpoch(db,'c',b)).toBe(before);
});
it('advances only the individually reset MAC and preserves manual reset fences',async()=>{
 const old=await reset.campaignResetEpoch(db,'c',a);vi.setSystemTime(base+22*60000);const check=vi.fn(async()=>{});
 await reset.advanceDeviceWorkReset(db,'c',a,policy,base,check);
 expect(await reset.campaignResetEpoch(db,'c',a)).not.toBe(old);expect(await reset.campaignResetEpoch(db,'c',b)).toBe(old);
 rows.set(reset.campaignResetKey('c'),{version:1,epoch:'manual',resetAt:Date.now()});
 expect(await reset.campaignResetEpoch(db,'c',a)).toMatch(/^manual-w-/);expect(await reset.campaignResetEpoch(db,'c',b)).toMatch(/^manual-w-/);
 expect(check).toHaveBeenCalled();
 const writes=db.systemSetting.upsert.mock.calls.length;await reset.advanceDeviceWorkReset(db,'c',a,policy,base,check);expect(db.systemSetting.upsert.mock.calls.length).toBe(writes);
});
it('refuses future device epoch advancement or an unowned lease',async()=>{
 vi.setSystemTime(base-1);await expect(reset.advanceDeviceWorkReset(db,'c',a,policy,base,async()=>{})).rejects.toThrow();
 vi.setSystemTime(base+22*60000);await expect(reset.advanceDeviceWorkReset(db,'c',a,policy,base,async()=>{throw Error('lease lost')})).rejects.toThrow('lease lost');expect(db.systemSetting.upsert).not.toHaveBeenCalled();
});
it('gives new consent after13:00 the next period rather than another reset in the current cohort',()=>{
 const deadline=nextWorkSessionBoundary(base+2*60000,a);expect(deadline).toBeGreaterThan(base+11*60*60000);
});
it('keeps native precision from ending access before the individual job while respecting campaign end',()=>{
 const deadline=nextWorkSessionBoundary(base-3600000,a),s={mac:a,authorizedAt:base-3600000,expiresAt:deadline,workResetAt:deadline};
 expect(workSessionDeadline(s,policy)).toBe(deadline);expect(nativeWorkSessionDeadline(s,deadline)).toBe(deadline+180000);
 expect(nativeWorkSessionDeadline(s,deadline,deadline+10000)).toBe(deadline+10000);
 expect(nativeWorkSessionDeadline({},deadline)).toBe(deadline);
 expect(hasWorkSessionNativeCap({...s,nativeExpiresAt:deadline+180001},deadline)).toBe(false);
});
it('adopts only verified active legacy work deadlines, never expired, revoked, exempt or manual-reset intents',()=>{
 const legacy={mac:a,authorizedAt:base-3600000,expiresAt:base,state:'active'};vi.setSystemTime(base-60000);
 expect(needsRollingWorkAdoption(legacy,policy)).toBe(true);
 for(const extra of [{state:'revoked'},{resetRequired:true},{expiresAt:base-120000},{accessMode:'exempt' as const},{expiresAt:base-30000}])expect(needsRollingWorkAdoption({...legacy,...extra},policy)).toBe(false);
});

it('separates a queued reset from Internet validity even hours after 13:21',()=>{
 vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');
 const s={mac:a,state:'active',authorizedAt:base-3600000,expiresAt:base+6*3600000,workResetAt:base,workResetQueueVersion:1 as const};
 vi.setSystemTime(base+3*3600000);
 expect(workSessionDeadline(s,policy)).toBe(s.expiresAt);
 expect(nativeWorkSessionDeadline(s,s.expiresAt)).toBe(s.expiresAt);
 expect(needsRollingWorkAdoption({...s,workResetNativeReady:true,nativeExpiresAt:base+3*3600000+60000},policy)).toBe(true);
});
it('migrates previously adopted fixed slots to a renewable queue contract',()=>{
 vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');vi.setSystemTime(base-3600000);
 expect(needsRollingWorkAdoption({mac:a,state:'active',authorizedAt:base-7200000,expiresAt:base+600000,workResetAt:base+600000,workResetNativeReady:true},policy)).toBe(true);
});

it('does not recreate a reset intent or its pulse generation when retrying an already claimed turn',async()=>{
 const {queuedWorkResetDue}=await import('@/lib/network/campaign-session-policy');
 expect(queuedWorkResetDue({state:'pending',mac:a,authorizedAt:base-3600000,expiresAt:0,workResetAt:base,workResetQueueVersion:1},policy,base+3600000)).toBe(false);
});

it('keeps noon rolling but rotates every MAC at 00:59 and caps both ledger and native access there',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_DRAIN_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_STARTED_AT','2026-11-09T13:00:00Z');
 const night=Date.UTC(2026,10,9,17,59);vi.setSystemTime(night-3600000);
 const epochA=await reset.campaignResetEpoch(db,'c',a),epochB=await reset.campaignResetEpoch(db,'c',b);
 const s={mac:a,state:'active',authorizedAt:night-12*3600000,expiresAt:night+24*3600000,workResetAt:night,workResetQueueVersion:1 as const};
 expect(workSessionDeadline(s,policy)).toBe(night);expect(nativeWorkSessionDeadline(s,s.expiresAt)).toBe(night);expect(needsRollingWorkAdoption({...s,workResetNativeReady:true,nativeExpiresAt:s.expiresAt},policy)).toBe(true);
 vi.setSystemTime(night);expect(await reset.campaignResetEpoch(db,'c',a)).not.toBe(epochA);expect(await reset.campaignResetEpoch(db,'c',b)).not.toBe(epochB);
 expect(workSessionDeadline(s,policy)).toBe(night);
 const fresh={...s,authorizedAt:night+60000,expiresAt:night+24*3600000};expect(workSessionDeadline(fresh,policy)).toBe(fresh.expiresAt);
 const morningEpoch=await reset.campaignResetEpoch(db,'c',b);vi.setSystemTime(base+60000);expect(await reset.campaignResetEpoch(db,'c',b)).toBe(morningEpoch);
});
it('does not expire existing sessions at activation or carry the nightly MAC slot offset forward',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_STARTED_AT','2026-11-09T13:00:00Z');
 const night=Date.UTC(2026,10,9,17,59);vi.setSystemTime(night-3600000);
 const {workAccessLease}=await import('@/lib/network/campaign-session-policy');expect(workAccessLease(night+86400000)).toBe(night);
 const legacy={mac:a,authorizedAt:night-2*86400000,expiresAt:night+86400000,workResetAt:night+600000,workResetQueueVersion:1 as const};expect(workSessionDeadline(legacy,policy)).toBe(night);
});

it('does not alter an ordinary non-work native deadline merely by enabling nightly work resets',()=>{
 vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_STARTED_AT','2026-11-09T13:00:00Z');const night=Date.UTC(2026,10,9,17,59);vi.setSystemTime(night-3600000);expect(nativeWorkSessionDeadline({},night+3600000)).toBe(night+3600000);
});
it('F-18d0de30bc: nightly mode rotates at the nightly cutoff under rolling reset, and gateway campaigns ignore the UniFi rolling base',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_NIGHTLY_ENABLED','false');
 rows.set('campaignHotspot:sessionPolicy:c',{...policy,workResetMode:'nightly'});
 vi.setSystemTime(Date.UTC(2026,10,12,10));
 const day1=await reset.campaignResetEpoch(db,'c',a),gateway1=await reset.campaignResetEpoch(db,'c',a,{gateway:true});
 vi.setSystemTime(Date.UTC(2026,10,13,10));
 expect(await reset.campaignResetEpoch(db,'c',a)).not.toBe(day1);
 expect(await reset.campaignResetEpoch(db,'c',a,{gateway:true})).not.toBe(gateway1);
});
