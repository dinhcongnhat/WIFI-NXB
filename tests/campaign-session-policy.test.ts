import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {nextWorkSessionBoundary,previousWorkSessionBoundary,readSessionPolicyConfig} from '@/lib/network/campaign-session-policy';
// Historical 13:00 rollout fences remain supported via explicit configuration.
beforeEach(()=>vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','360'));
afterEach(()=>vi.unstubAllEnvs());
it.each([
 ['2026-11-02T17:58:59.999Z','2026-11-02T17:59:00Z','2026-11-02T06:00:00Z'],
 ['2026-11-02T17:59:00Z','2026-11-03T06:00:00Z','2026-11-02T17:59:00Z'],
 ['2026-11-02T17:59:00.001Z','2026-11-03T06:00:00Z','2026-11-02T17:59:00Z'],
 ['2026-11-03T05:59:59.999Z','2026-11-03T06:00:00Z','2026-11-02T17:59:00Z'],
 ['2026-11-03T06:00:00Z','2026-11-03T17:59:00Z','2026-11-03T06:00:00Z'],
 ['2026-11-03T06:00:00.001Z','2026-11-03T17:59:00Z','2026-11-03T06:00:00Z'],
])('uses Vietnam wall-clock boundaries before/at/after %s',(time,next,previous)=>{
 expect(nextWorkSessionBoundary(Date.parse(time))).toBe(Date.parse(next));
 expect(previousWorkSessionBoundary(Date.parse(time))).toBe(Date.parse(previous));
});
it('defaults old and missing policies to relative duration',()=>{
 expect(readSessionPolicyConfig(null)).toEqual({version:1,sessionMinutes:240,workSessionEnabled:false});
 expect(readSessionPolicyConfig({version:1,sessionMinutes:30}).workSessionEnabled).toBe(false);
});
it.each(['true',1,null])('rejects invalid work-session flag %s',workSessionEnabled=>expect(()=>readSessionPolicyConfig({version:1,sessionMinutes:30,workSessionEnabled})).toThrow());
it('rejects enabled policies without a durable activation time',()=>expect(()=>readSessionPolicyConfig({version:1,sessionMinutes:30,workSessionEnabled:true})).toThrow());
it('changes portal reset epoch on activation and each boundary, while preserving manual resets',async()=>{
 const {campaignResetEpoch}=await import('@/lib/network/campaign-reset-policy');
 const rows=new Map<string,any>();const db={systemSetting:{findUnique:async({where}:any)=>rows.get(where.key)??null}};
 expect(await campaignResetEpoch(db,'c1')).toBe('');
 rows.set('campaignHotspot:sessionPolicy:c1',{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1793610000000}});
 const {vi}=await import('vitest');vi.useFakeTimers({toFake:['Date']});
 try{
  vi.setSystemTime('2026-11-03T05:59:59.999Z');const previous=await campaignResetEpoch(db,'c1');
  vi.setSystemTime('2026-11-03T06:00:00Z');const current=await campaignResetEpoch(db,'c1');expect(current).not.toBe(previous);
  vi.setSystemTime('2026-11-03T06:01:00Z');expect(await campaignResetEpoch(db,'c1')).toBe(current);
  rows.set('campaignHotspot:reset:c1',{value:{version:1,epoch:'manual-reset'}});expect(await campaignResetEpoch(db,'c1')).not.toBe(current);
 }finally{vi.useRealTimers();}
});
it('accepts only native caps that cannot outlive the Portal deadline',async()=>{
 const {hasWorkSessionNativeCap,nativeGrantMinutes}=await import('@/lib/network/campaign-session-policy');
 expect(hasWorkSessionNativeCap({nativeExpiresAt:120001},120000)).toBe(false);
 expect(hasWorkSessionNativeCap({nativeExpiresAt:105000},120000)).toBe(true);
 expect(nativeGrantMinutes(120000,30000)).toBe(1);
 expect(nativeGrantMinutes(120000,46000)).toBe(0);
});

it('spreads individual scheduled work resets after the base boundary without changing the global clock',()=>{
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');
 try{
  const before=Date.UTC(2026,10,10,5,0),base=Date.UTC(2026,10,10,6,0);
  const values=Array.from({length:100},(_,i)=>nextWorkSessionBoundary(before,`02:11:22:33:44:${i.toString(16).padStart(2,'0')}`));
  expect(new Set(values).size).toBeGreaterThan(10);
  expect(Math.min(...values)).toBeGreaterThanOrEqual(base+120000);expect(Math.max(...values)).toBeLessThan(base+22*60000);
  expect(nextWorkSessionBoundary(before)).toBe(base);
 }finally{vi.unstubAllEnvs();}
});
