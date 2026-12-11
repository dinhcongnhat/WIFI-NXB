import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({skip:vi.fn(async()=>false),findDormant:vi.fn(),findMany:vi.fn(),aggregate:vi.fn(),deleteMany:vi.fn(),set:vi.fn(),watched:vi.fn(),runtime:vi.fn(),connection:vi.fn(),signed:vi.fn(),authorize:vi.fn(),process:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{portalGrantAttempt:{findMany:(args:any)=>args?.where?.errorCode==='DEVICE_AWAY'?m.findDormant(args):m.findMany(args),aggregate:m.aggregate,deleteMany:m.deleteMany}}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set},isVideoWatched:m.watched}));
vi.mock('@/lib/network/portal-grant-attempts',()=>({processPortalGrantAttempt:m.process,DEVICE_AWAY:'DEVICE_AWAY'}));
vi.mock('@/lib/attendance/runtime',async importOriginal=>({...await importOriginal<any>(),readPortalSessionId:m.signed,resolvePortalAccess:m.runtime}));
vi.mock('@/lib/network/campaign-hotspot',()=>({authorizeUnifiPortal:m.authorize}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:m.connection}));
vi.mock('@/lib/attendance/guest-skip',()=>({hasAttendanceGuestSkip:m.skip}));
import {runPortalGrantTick,wakePortalGrantWorker,resetPortalGrantWorkerForTests,GRANT_MAX_INFLIGHT,GRANT_MAX_PER_AP} from '@/lib/network/portal-grant-worker';
beforeEach(()=>{
 vi.clearAllMocks();m.findDormant.mockReset().mockResolvedValue([]);resetPortalGrantWorkerForTests(async()=>new Set());vi.stubEnv('PORTAL_DURABLE_CONNECT_ENABLED','true');vi.stubEnv('APP_SERVER_MODE','backend');
 m.findMany.mockReset().mockResolvedValue([]);m.aggregate.mockResolvedValue({_count:0,_min:{acceptedAt:null}});m.deleteMany.mockResolvedValue({count:0});m.process.mockReset().mockResolvedValue(undefined);
});
afterEach(()=>vi.unstubAllEnvs());
it('processes accepted work immediately without waiting for the recovery interval and coalesces wakes',async()=>{
 m.findMany.mockResolvedValueOnce([{id:'new-click',apMac:'ap1'}]).mockResolvedValue([]);
 wakePortalGrantWorker();wakePortalGrantWorker();wakePortalGrantWorker();
 await vi.waitFor(()=>expect(m.set).toHaveBeenCalledTimes(1));
 await vi.waitFor(()=>expect(m.process).toHaveBeenCalledTimes(1));expect(m.process.mock.calls[0][1]).toBe('new-click');
});
it('does not lose an admission that arrives while earlier work is still running',async()=>{
 let finish!:()=>void;m.process.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
 m.findMany.mockResolvedValueOnce([{id:'first',apMac:'ap1'}]).mockResolvedValue([]);
 await runPortalGrantTick();await vi.waitFor(()=>expect(m.process).toHaveBeenCalledTimes(1));
 m.findMany.mockResolvedValueOnce([{id:'next-click',apMac:'ap1'}]).mockResolvedValue([]);wakePortalGrantWorker();
 // The new click starts while the first attempt is still in flight.
 await vi.waitFor(()=>expect(m.process).toHaveBeenCalledTimes(2));expect(m.process.mock.calls[1][1]).toBe('next-click');
 finish();
});
it('does not hold a new click behind a slow attempt (no batch barrier)',async()=>{
 const slow=new Promise<void>(()=>{});m.process.mockImplementation(async(_db:unknown,id:string)=>{if(id==='slow')return slow;});
 m.findMany.mockResolvedValueOnce([{id:'slow',apMac:'ap1'},{id:'fast',apMac:'ap2'}]).mockResolvedValueOnce([{id:'later',apMac:'ap2'}]).mockResolvedValue([]);
 await runPortalGrantTick();
 await vi.waitFor(()=>expect(m.process.mock.calls.map(c=>c[1])).toEqual(['slow','fast','later']));
});
it('prefers new clicks over retries and excludes attempts already in flight',async()=>{
 let finish!:()=>void;m.process.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
 m.findMany.mockResolvedValueOnce([{id:'busy',apMac:'ap1'}]).mockResolvedValue([]);
 await runPortalGrantTick();await vi.waitFor(()=>expect(m.process).toHaveBeenCalledTimes(1));
 await runPortalGrantTick();
 const args=m.findMany.mock.calls.at(-1)![0];
 expect(args.orderBy).toEqual([{retries:'asc'},{retryAt:'asc'}]);
 expect(args.where.id).toEqual({notIn:['busy']});
 finish();
});
it('bounds concurrent attempts per AP and overall',async()=>{
 m.process.mockImplementation(()=>new Promise<void>(()=>{}));
 const rows=[...Array.from({length:10},(_,i)=>({id:'room-'+i,apMac:'ap1'})),...Array.from({length:10},(_,i)=>({id:'other-'+i,apMac:'ap2'}))];
 m.findMany.mockResolvedValueOnce(rows).mockResolvedValue([]);
 await runPortalGrantTick();
 const ids=m.process.mock.calls.map(c=>c[1] as string);
 expect(ids.filter(id=>id.startsWith('room-'))).toHaveLength(GRANT_MAX_PER_AP);
 expect(ids.length).toBeLessThanOrEqual(GRANT_MAX_INFLIGHT);
});
it('does not run native work in the frontend process',async()=>{
 vi.stubEnv('APP_SERVER_MODE','frontend');wakePortalGrantWorker();await new Promise<void>(resolve=>queueMicrotask(resolve));
 expect(m.findMany).not.toHaveBeenCalled();expect(m.process).not.toHaveBeenCalled();
});

it('rechecks advertisement completion before a durable attempt reaches native grant',async()=>{
 m.signed.mockReturnValue({mac:'aa'});m.connection.mockResolvedValue({id:'controller'});
 m.runtime.mockResolvedValue({portalSessionId:'signed',device:'mobile',campaign:{id:'campaign'},layout:{elements:[{type:'video_gate',enabled:true}]}});
 m.watched.mockResolvedValue(false);
 m.findMany.mockResolvedValueOnce([{id:'new-click',apMac:'ap1'}]);
 await runPortalGrantTick();
 const validate=m.process.mock.calls[0][2].validate;
 await expect(validate('signed',{connectionId:'controller',campaignId:'campaign'})).rejects.toThrow(/video/i);
 m.watched.mockResolvedValue(true);
 await expect(validate('signed',{connectionId:'controller',campaignId:'campaign'})).resolves.toBeUndefined();
});

it('F-cfac79ae82: rechecks the published attendance gate before a durable attempt reaches native grant',async()=>{
 m.signed.mockReturnValue({mac:'aa'});m.connection.mockResolvedValue({id:'controller'});
 const runtime={portalSessionId:'signed',device:'mobile',campaign:{id:'campaign'},attendanceSession:{id:'m1'},isAlreadyRegistered:false,isGuest:false,layout:{elements:[{type:'attendance_gate',enabled:true}]}};
 m.runtime.mockResolvedValue(runtime);m.skip.mockResolvedValue(false);
 m.authorize.mockImplementation(async(_token:string,_acceptedAt:number,beforeNative:()=>Promise<void>)=>{await beforeNative();return {redirect:'/target'};});
 m.findMany.mockResolvedValueOnce([{id:'new-click',apMac:'ap1'}]);
 await runPortalGrantTick();const deps=m.process.mock.calls[0][2];
 await expect(deps.validate('signed',{connectionId:'controller',campaignId:'campaign'})).rejects.toThrow(/attendance/i);
 await expect(deps.authorize('signed',1,async()=>{})).rejects.toThrow(/attendance/i);
 m.skip.mockResolvedValue(true);
 await expect(deps.validate('signed',{connectionId:'controller',campaignId:'campaign'})).resolves.toBeUndefined();
 m.skip.mockResolvedValue(false);m.runtime.mockResolvedValue({...runtime,isAlreadyRegistered:true});
 await expect(deps.validate('signed',{connectionId:'controller',campaignId:'campaign'})).resolves.toBeUndefined();
});

it('checks video proof again at the actual native write boundary',async()=>{
 m.signed.mockReturnValue({mac:'aa'});m.connection.mockResolvedValue({id:'controller'});
 m.runtime.mockResolvedValue({portalSessionId:'signed',device:'mobile',campaign:{id:'campaign'},layout:{elements:[{type:'video_gate',enabled:true}]}});
 m.watched.mockResolvedValue(true);m.authorize.mockImplementation(async(_token,_acceptedAt,beforeNative)=>{m.watched.mockResolvedValue(false);await beforeNative();return {redirect:'/target'};});
 m.findMany.mockResolvedValueOnce([{id:'new-click',apMac:'ap1'}]);
 await runPortalGrantTick();const deps=m.process.mock.calls[0][2];
 await deps.validate('signed',{connectionId:'controller',campaignId:'campaign'});
 await expect(deps.authorize('signed',1,async()=>{})).rejects.toThrow(/video/i);
});

it('does not spin on an unexpected processing failure',async()=>{
 m.process.mockRejectedValue(new Error('database unavailable'));
 m.findMany.mockReset().mockResolvedValue([{id:'broken',apMac:'ap1'}]);
 await runPortalGrantTick();
 await new Promise(resolve=>setTimeout(resolve,50));
 expect(m.process).toHaveBeenCalledTimes(1);
});
it('keeps departed devices asleep without AP work and resumes them when they reassociate',async()=>{
 const away=[{id:'away-1',apMac:'ap1',mac:'AA:BB:CC:00:00:01',connectionId:'c',site:'default'},{id:'away-2',apMac:'ap1',mac:'aa:bb:cc:00:00:02',connectionId:'c',site:'default'}];
 m.findDormant.mockResolvedValue(away);
 const present=new Set<string>();resetPortalGrantWorkerForTests(async()=>present);
 await runPortalGrantTick();
 expect(m.process).not.toHaveBeenCalled();
 // Main query never selects sleeping attempts.
 expect(m.findMany.mock.calls[0][0].where.AND[1]).toEqual({OR:[{errorCode:null},{errorCode:{not:'DEVICE_AWAY'}}]});
 present.add('aa:bb:cc:00:00:01');resetPortalGrantWorkerForTests(async()=>present);m.findDormant.mockResolvedValue(away);
 await runPortalGrantTick();
 await vi.waitFor(()=>expect(m.process.mock.calls.map(c=>c[1])).toEqual(['away-1']));
});
it('reads station presence at most once per interval and tolerates controller failure',async()=>{
 const reader=vi.fn().mockRejectedValue(new Error('controller down'));resetPortalGrantWorkerForTests(reader);
 m.findDormant.mockResolvedValue([{id:'away',apMac:'ap1',mac:'aa:bb:cc:00:00:01',connectionId:'c',site:'default'}]);
 await runPortalGrantTick();await runPortalGrantTick();
 expect(reader).toHaveBeenCalledTimes(1);expect(m.process).not.toHaveBeenCalled();
});
