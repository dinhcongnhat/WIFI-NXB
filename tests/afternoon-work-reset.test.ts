import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {previousWorkSessionBoundary,nextWorkSessionBoundary,queuedWorkResetDue,workSessionResetTimes} from '@/lib/network/campaign-session-policy';
import {campaignResetEpoch,deviceWorkResetKey,advanceDeviceWorkReset} from '@/lib/network/campaign-reset-policy';
const policy={version:1 as const,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.UTC(2026,10,3,1)};
const mac='02:11:22:33:44:01',rows=new Map<string,any>();
const db={systemSetting:{findUnique:async({where}:any)=>rows.has(where.key)?{value:rows.get(where.key)}:null,upsert:async({where,create,update}:any)=>{rows.set(where.key,rows.has(where.key)?update.value:create.value);}}};
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-11T02:00:00Z');vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','420');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','true');vi.stubEnv('UNIFI_WORK_RESET_ROLLING_STARTED_AT','2026-11-09T06:30:00Z');rows.clear();rows.set('campaignHotspot:sessionPolicy:c',policy);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
it('defaults to 13:30 local when the afternoon override is absent',()=>{
 vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE',undefined);
 vi.stubEnv('UNIFI_WORK_RESET_ROLLING_ENABLED','false');
 const boundary=Date.parse('2026-11-11T06:30:00Z');
 expect(workSessionResetTimes()).toEqual(['00:59','13:30']);
 expect(nextWorkSessionBoundary(boundary-1)).toBe(boundary);
 expect(previousWorkSessionBoundary(boundary)).toBe(boundary);
});
it('keeps 13:00 in morning and selects 14:00, with midnight unchanged',()=>{
 expect(workSessionResetTimes()).toEqual(['00:59','14:00']);
 const night=Date.parse('2026-11-10T17:59:00Z'),two=Date.parse('2026-11-11T07:00:00Z');
 expect(previousWorkSessionBoundary(Date.parse('2026-11-11T06:59:59Z'))).toBe(night);
 expect(nextWorkSessionBoundary(Date.parse('2026-11-11T06:00:00Z'))).toBe(two);
 expect(previousWorkSessionBoundary(two)).toBe(two);
 expect(nextWorkSessionBoundary(two)).toBe(Date.parse('2026-11-11T17:59:00Z'));
});
it('preserves epoch baseline and accepts historical 13:00 device markers',async()=>{
 expect(await campaignResetEpoch(db,'c',mac)).toBe(`w-${policy.workSessionEnabledAt}-${Date.parse('2026-11-09T06:00:00Z')}`);
 rows.set(deviceWorkResetKey('c',mac),{version:1,enabledAt:policy.workSessionEnabledAt,boundary:Date.parse('2026-11-10T06:00:00Z')});
 expect(await campaignResetEpoch(db,'c',mac)).toContain(String(Date.parse('2026-11-10T06:00:00Z')));
});
it('advances only target MAC when its new 14:00 turn is claimed',async()=>{
 vi.setSystemTime('2026-11-11T07:01:00Z');const other=await campaignResetEpoch(db,'c','02:11:22:33:44:02');
 await advanceDeviceWorkReset(db,'c',mac,policy,Date.parse('2026-11-11T07:00:00Z'),async()=>{});
 expect(await campaignResetEpoch(db,'c',mac)).toContain(String(Date.parse('2026-11-11T07:00:00Z')));
 expect(await campaignResetEpoch(db,'c','02:11:22:33:44:02')).toBe(other);
});
it('does not claim 14:00 queue at 13:00 and has no closing cutoff',()=>{
 const s={state:'active',authorizedAt:Date.now(),expiresAt:Date.parse('2026-11-11T17:59:00Z'),workResetQueueVersion:1 as const,workResetAt:Date.parse('2026-11-11T07:00:00Z')};
 expect(queuedWorkResetDue(s,policy,Date.parse('2026-11-11T06:20:00Z'))).toBe(false);
 expect(queuedWorkResetDue(s,policy,Date.parse('2026-11-11T10:00:00Z'))).toBe(true);
});
it('supports 13:30 without changing existing device epochs or ending queued access early',async()=>{
 vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','390');
 expect(workSessionResetTimes()).toEqual(['00:59','13:30']);
 const boundary=Date.parse('2026-11-11T06:30:00Z');
 expect(nextWorkSessionBoundary(Date.parse('2026-11-11T06:29:59Z'))).toBe(boundary);
 expect(previousWorkSessionBoundary(boundary-1)).toBe(Date.parse('2026-11-10T17:59:00Z'));
 expect(previousWorkSessionBoundary(boundary)).toBe(boundary);
 const session={state:'active',authorizedAt:Date.now(),expiresAt:Date.parse('2026-11-11T17:59:00Z'),workResetQueueVersion:1 as const,workResetAt:boundary};
 expect(queuedWorkResetDue(session,policy,boundary-1)).toBe(false);
 expect(queuedWorkResetDue(session,policy,boundary)).toBe(true);
 rows.set(deviceWorkResetKey('c',mac),{version:1,enabledAt:policy.workSessionEnabledAt,boundary:Date.parse('2026-11-10T07:00:00Z')});
 expect(await campaignResetEpoch(db,'c',mac)).toContain(String(Date.parse('2026-11-10T07:00:00Z')));
});
