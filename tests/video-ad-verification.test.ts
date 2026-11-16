import {beforeEach,describe,expect,it,vi} from 'vitest';
const state=vi.hoisted(()=>({values:new Map<string,string>()}));
vi.mock('@/lib/redis',()=>({redis:{get:vi.fn(async(key:string)=>state.values.get(key)??null),set:vi.fn(async(key:string,value:string,...args:unknown[])=>{if(args.includes('NX')&&state.values.has(key))return null;state.values.set(key,value);return 'OK';})}}));
import {startVideoWait,remainingVideoWait,publishedVideoWaitSeconds} from '@/lib/video-ad-verification';
beforeEach(()=>state.values.clear());
describe('server verified advertisement wait',()=>{
 it('cannot finish before server has started the signed context wait',async()=>{expect(await remainingVideoWait('signed-revision-a',5,1000)).toBe(5000);});
 it('waits published duration and accepts only once elapsed',async()=>{await startVideoWait('signed-revision-a',5,1000);expect(await remainingVideoWait('signed-revision-a',5,5999)).toBe(1);expect(await remainingVideoWait('signed-revision-a',5,6000)).toBe(0);});
 it('repeated starts preserve the original deadline',async()=>{await startVideoWait('session',5,1000);await startVideoWait('session',5,3000);expect(await remainingVideoWait('session',5,6000)).toBe(0);});
 it('does not reuse proof across a new signed revision or reset epoch',async()=>{await startVideoWait('revision-a',5,1000);expect(await remainingVideoWait('revision-b',5,6000)).toBe(5000);});
 it('reads only the current device published gate, using a safe legacy default',()=>{expect(publishedVideoWaitSeconds({elements:[{type:'video_gate',enabled:true,skipAfter:8}]},'mobile')).toBe(8);expect(publishedVideoWaitSeconds({elements:[{type:'video_gate',enabled:true}]},'mobile')).toBe(5);expect(publishedVideoWaitSeconds({schemaVersion:2,variants:{mobile:{flow:{videoGate:{element:{type:'video_gate',enabled:true,skipAfter:12}}}}}},'mobile')).toBe(12);});
 it('uses published legacy child props rather than shortening the advertised gate duration',()=>{expect(publishedVideoWaitSeconds({children:[{type:'video_gate',props:{enabled:true,skipAfter:15}}]},'mobile')).toBe(15);});
 it('does not coerce malformed published durations into an immediate bypass',()=>{expect(publishedVideoWaitSeconds({elements:[{type:'video_gate',enabled:true,skipAfter:-2}]},'mobile')).toBe(5);expect(publishedVideoWaitSeconds({elements:[{type:'video_gate',enabled:true,skipAfter:0}]},'mobile')).toBe(0);});
});

