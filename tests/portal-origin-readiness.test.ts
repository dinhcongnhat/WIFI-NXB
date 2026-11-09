import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {assertPortalOriginReady} from '@/lib/network/portal-origin-readiness';
const fetcher=vi.fn();
beforeEach(()=>{process.env.NEXT_PUBLIC_APP_URL='https://wifi.example.com';vi.stubGlobal('fetch',fetcher);fetcher.mockReset();fetcher.mockResolvedValue(new Response(JSON.stringify({status:'ok',mode:'backend'}),{status:200}));});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('probes only the configured HTTPS backend health URL without following redirects or caching',async()=>{
 await assertPortalOriginReady();expect(fetcher).toHaveBeenCalledWith('https://wifi.example.com/api/monitor/health',expect.objectContaining({redirect:'error',cache:'no-store',signal:expect.any(AbortSignal)}));
});
it.each([undefined,'http://wifi.example.com','https://user:pass@wifi.example.com','https://wifi.example.com/path','https://wifi.example.com?target=elsewhere'])('rejects invalid configured origins before fetching: %s',async origin=>{
 if(origin===undefined)delete process.env.NEXT_PUBLIC_APP_URL;else process.env.NEXT_PUBLIC_APP_URL=origin;
 await expect(assertPortalOriginReady()).rejects.toThrow();expect(fetcher).not.toHaveBeenCalled();
});
it.each([{status:503,payload:{status:'ok',mode:'backend'}},{status:200,payload:{status:'ok',mode:'frontend'}},{status:200,payload:{status:'bad',mode:'backend'}},{status:200,payload:null},{status:302,payload:{status:'ok',mode:'backend'}}])('rejects unavailable or incorrect backend health: %j',async({status,payload})=>{
 fetcher.mockResolvedValueOnce(new Response(JSON.stringify(payload),{status}));await expect(assertPortalOriginReady()).rejects.toThrow();
});
it('rejects a network failure or invalid JSON health response',async()=>{
 fetcher.mockRejectedValueOnce(Error('Connection refused'));await expect(assertPortalOriginReady()).rejects.toThrow();
 fetcher.mockResolvedValueOnce(new Response('not JSON',{status:200}));await expect(assertPortalOriginReady()).rejects.toThrow();
});
it('aborts an unresponsive HTTPS origin after five seconds',async()=>{
 vi.useFakeTimers();fetcher.mockImplementationOnce((_url:string,options:RequestInit)=>new Promise((_resolve,reject)=>options.signal!.addEventListener('abort',()=>reject(Error('aborted')))));
 const result=expect(assertPortalOriginReady()).rejects.toThrow();await vi.advanceTimersByTimeAsync(4999);expect(fetcher.mock.calls[0][1].signal.aborted).toBe(false);await vi.advanceTimersByTimeAsync(1);await result;expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
});
