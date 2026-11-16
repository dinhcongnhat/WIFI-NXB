import {beforeEach,expect,it,vi} from 'vitest';
const state=vi.hoisted(()=>({values:new Map<string,string>()}));
vi.mock('ioredis',()=>({default:class {async get(key:string){return state.values.get(key)??null;}async set(key:string,value:string){state.values.set(key,value);return 'OK';}}}));
import {isVideoWatched,setVideoWatched} from '@/lib/redis';
beforeEach(()=>state.values.clear());
it('rejects legacy watched markers that were minted without server duration verification',async()=>{state.values.set('video:signed:aa','1');expect(await isVideoWatched('signed:aa')).toBe(false);});
it('accepts only the versioned watched proof minted after verification',async()=>{await setVideoWatched('signed:aa');expect(await isVideoWatched('signed:aa')).toBe(true);expect(state.values.has('video:signed:aa')).toBe(false);});
