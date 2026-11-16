import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {createPreparedPortalConnect} from '@/lib/portal-prepared-connect';
const url='https://wifi.nxbctqg.net/api/connect?mac=aa:bb:cc:dd:ee:ff&portalSessionId=signed';
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('window',{location:{origin:'https://wifi.nxbctqg.net'}});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const ready=()=>new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}}));
it('shares one real authorization request among buttons and lets a fresh prepared click skip all network requests',async()=>{
 const fetcher=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>ready());vi.stubGlobal('fetch',fetcher);const prepared=createPreparedPortalConnect();
 await expect(Promise.all([prepared.prepare(url),prepared.prepare(url+'&countdownElementId=another-button')])).resolves.toEqual(['https://stbook.vn/','https://stbook.vn/']);
 expect(prepared.ready(url)).toBe('https://stbook.vn/');expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0][1]?.method).toBe('POST');
 prepared.clear();
});
it('discards stale preparation rather than navigating using old authorization evidence',async()=>{
 const fetcher=vi.fn(async()=>ready());vi.stubGlobal('fetch',fetcher);const prepared=createPreparedPortalConnect();
 await prepared.prepare(url);await vi.advanceTimersByTimeAsync(15001);expect(prepared.ready(url)).toBeUndefined();
 await prepared.prepare(url);expect(fetcher).toHaveBeenCalledTimes(2);prepared.clear();
});
it('does not retain a failed request and permits an explicit retry',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({error:'Session changed'}),{status:403})).mockResolvedValueOnce(ready());vi.stubGlobal('fetch',fetcher);
 const prepared=createPreparedPortalConnect();await expect(prepared.prepare(url)).rejects.toThrow();expect(prepared.ready(url)).toBeUndefined();
 await expect(prepared.prepare(url)).resolves.toBe('https://stbook.vn/');expect(fetcher).toHaveBeenCalledTimes(2);prepared.clear();
});
it('cancels pending preparation on session change without retaining a target',async()=>{
 vi.stubGlobal('fetch',vi.fn(()=>new Promise(()=>{})));const prepared=createPreparedPortalConnect();const result=prepared.prepare(url).catch(error=>error);
 prepared.clear();expect((await result).name).toBe('AbortError');expect(prepared.ready(url)).toBeUndefined();
});
it('retains a signed read-only status handoff only after durable AP confirmation',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({code:'PORTAL_GRANT_PENDING',statusUrl:'/api/connect/status?attemptId=a1',state:'accepted'}),{status:202,headers:{'X-Portal-Poll-After-Ms':'250'}})).mockResolvedValueOnce(ready());vi.stubGlobal('fetch',fetcher);
 const prepared=createPreparedPortalConnect(),pending=prepared.prepare(url);expect(prepared.handoff(url)).toBeUndefined();await vi.advanceTimersByTimeAsync(250);await pending;
 const handoff=new URL(prepared.handoff(url)!);expect(handoff.pathname).toBe('/api/connect/status');expect(handoff.searchParams.get('attemptId')).toBe('a1');expect(handoff.searchParams.get('portalSessionId')).toBe('signed');
 prepared.clear();
});
it('retains a fast Reset-fenced handoff when the first POST already returns a ready attempt',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}}),{headers:{'X-Portal-Status-Url':'/api/connect/status?attemptId=already-ready'}})));
 const prepared=createPreparedPortalConnect();await prepared.prepare(url);
 expect(new URL(prepared.handoff(url)!).searchParams.get('attemptId')).toBe('already-ready');prepared.clear();
});
it('does not accept an advertised cross-origin handoff',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}}),{headers:{'X-Portal-Status-Url':'https://other.test/api/connect/status?attemptId=stolen'}})));
 const prepared=createPreparedPortalConnect();await prepared.prepare(url);expect(prepared.handoff(url)).toBeUndefined();prepared.clear();
});
