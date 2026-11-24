import {afterEach,expect,it,vi} from 'vitest';
vi.mock('@/lib/prisma',()=>({prisma:{}}));
import {sharedMcaDump} from '@/lib/network/ap-ssh';
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers();});
it('serves concurrent reads of one pinned AP from a single mca-dump',async()=>{
 let release!:(v:string)=>void;const load=vi.fn(()=>new Promise<string>(r=>{release=r;}));
 const reads=Array.from({length:10},()=>sharedMcaDump('ap1|pin',load));release('{"mac":"ap1"}');
 expect(await Promise.all(reads)).toEqual(Array(10).fill('{"mac":"ap1"}'));expect(load).toHaveBeenCalledTimes(1);
});
it('never shares across APs or host keys and refreshes after the window',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(0);
 const load=vi.fn(async()=>'dump');
 await sharedMcaDump('ap1|pin',load);await sharedMcaDump('ap2|pin',load);await sharedMcaDump('ap1|other-pin',load);
 expect(load).toHaveBeenCalledTimes(3);
 vi.setSystemTime(999);await sharedMcaDump('ap1|pin',load);expect(load).toHaveBeenCalledTimes(3);
 vi.setSystemTime(1001);await sharedMcaDump('ap1|pin',load);expect(load).toHaveBeenCalledTimes(4);
});
it('does not keep a failed dump and can be disabled',async()=>{
 const load=vi.fn().mockRejectedValueOnce(new Error('AP busy')).mockResolvedValue('dump');
 await expect(sharedMcaDump('ap|pin',load)).rejects.toThrow('AP busy');
 await expect(sharedMcaDump('ap|pin',load)).resolves.toBe('dump');
 vi.stubEnv('UNIFI_AP_MCA_DUMP_SHARE_MS','0');
 await sharedMcaDump('ap|pin',load);await sharedMcaDump('ap|pin',load);expect(load).toHaveBeenCalledTimes(4);
});
