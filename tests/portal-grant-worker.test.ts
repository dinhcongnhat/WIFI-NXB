import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({findMany:vi.fn(),aggregate:vi.fn(),deleteMany:vi.fn(),set:vi.fn(),watched:vi.fn(),runtime:vi.fn(),connection:vi.fn(),signed:vi.fn(),authorize:vi.fn(),process:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{portalGrantAttempt:{findMany:m.findMany,aggregate:m.aggregate,deleteMany:m.deleteMany}}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set},isVideoWatched:m.watched}));
vi.mock('@/lib/network/portal-grant-attempts',()=>({processPortalGrantAttempt:m.process}));
vi.mock('@/lib/attendance/runtime',async importOriginal=>({...await importOriginal<any>(),readPortalSessionId:m.signed,resolvePortalAccess:m.runtime}));
vi.mock('@/lib/network/campaign-hotspot',()=>({authorizeUnifiPortal:m.authorize}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:m.connection}));
import {runPortalGrantTick,wakePortalGrantWorker} from '@/lib/network/portal-grant-worker';
beforeEach(()=>{
 vi.clearAllMocks();vi.stubEnv('PORTAL_DURABLE_CONNECT_ENABLED','true');vi.stubEnv('APP_SERVER_MODE','backend');
 m.findMany.mockResolvedValue([{id:'new-click'}]);m.aggregate.mockResolvedValue({_count:0,_min:{acceptedAt:null}});m.deleteMany.mockResolvedValue({count:0});m.process.mockResolvedValue(undefined);
});
afterEach(()=>vi.unstubAllEnvs());
it('processes accepted work immediately without waiting for the recovery interval and coalesces wakes',async()=>{
 wakePortalGrantWorker();wakePortalGrantWorker();wakePortalGrantWorker();
 await vi.waitFor(()=>expect(m.set).toHaveBeenCalledTimes(1));
 expect(m.process).toHaveBeenCalledTimes(1);expect(m.process.mock.calls[0][1]).toBe('new-click');
});
it('does not lose an admission that arrives during an existing tick',async()=>{
 let finish!:()=>void;m.process.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
 const tick=runPortalGrantTick();await vi.waitFor(()=>expect(m.process).toHaveBeenCalledTimes(1));
 m.findMany.mockResolvedValue([{id:'next-click'}]);wakePortalGrantWorker();finish();await tick;
 await vi.waitFor(()=>expect(m.set).toHaveBeenCalledTimes(2));expect(m.process.mock.calls[1][1]).toBe('next-click');
});
it('does not run native work in the frontend process',async()=>{
 vi.stubEnv('APP_SERVER_MODE','frontend');wakePortalGrantWorker();await new Promise<void>(resolve=>queueMicrotask(resolve));
 expect(m.findMany).not.toHaveBeenCalled();expect(m.process).not.toHaveBeenCalled();
});

it('rechecks advertisement completion before a durable attempt reaches native grant',async()=>{
 m.signed.mockReturnValue({mac:'aa'});m.connection.mockResolvedValue({id:'controller'});
 m.runtime.mockResolvedValue({portalSessionId:'signed',device:'mobile',campaign:{id:'campaign'},layout:{elements:[{type:'video_gate',enabled:true}]}});
 m.watched.mockResolvedValue(false);
 await runPortalGrantTick();
 const validate=m.process.mock.calls[0][2].validate;
 await expect(validate('signed',{connectionId:'controller',campaignId:'campaign'})).rejects.toThrow(/video/i);
 m.watched.mockResolvedValue(true);
 await expect(validate('signed',{connectionId:'controller',campaignId:'campaign'})).resolves.toBeUndefined();
});

it('checks video proof again at the actual native write boundary',async()=>{
 m.signed.mockReturnValue({mac:'aa'});m.connection.mockResolvedValue({id:'controller'});
 m.runtime.mockResolvedValue({portalSessionId:'signed',device:'mobile',campaign:{id:'campaign'},layout:{elements:[{type:'video_gate',enabled:true}]}});
 m.watched.mockResolvedValue(true);m.authorize.mockImplementation(async(_token,_acceptedAt,beforeNative)=>{m.watched.mockResolvedValue(false);await beforeNative();return {redirect:'/target'};});
 await runPortalGrantTick();const deps=m.process.mock.calls[0][2];
 await deps.validate('signed',{connectionId:'controller',campaignId:'campaign'});
 await expect(deps.authorize('signed',1,async()=>{})).rejects.toThrow(/video/i);
});
