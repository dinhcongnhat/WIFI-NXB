import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {connectPortalInline,PortalConnectionError} from '../src/lib/portal-connect-client';
const url='https://wifi.nxbctqg.net/api/connect?mac=aa%3Abb%3Acc%3Add%3Aee%3Aff&ssid=NXBST-2026&apMac=11%3A22%3A33%3A44%3A55%3A66&unifiSite=default';
const pending=()=>new Response(JSON.stringify({code:'UNIFI_AUTHORIZATION_PENDING',portalUrl:'/portal?ssid=NXBST-2026'}),{status:202,headers:{'Retry-After':'2'}});
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('window',{location:{origin:'https://wifi.nxbctqg.net'}});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
describe('captive browser request recovery',()=>{
 it.each(['fetch','body'])('exits with a recovery URL when %s ignores AbortSignal indefinitely',async where=>{
  vi.stubGlobal('fetch',vi.fn(()=>where==='fetch'?new Promise(()=>{}):Promise.resolve({status:200,ok:true,json:()=>new Promise(()=>{})})));
  const outcome=connectPortalInline(url,new AbortController().signal,vi.fn()).catch(e=>e);
  await vi.advanceTimersByTimeAsync(45001);const settled=await Promise.race([outcome,Promise.resolve('still-hanging')]);
  expect(settled).toBeInstanceOf(PortalConnectionError);expect(settled.portalUrl).toMatch(/^\/portal\?/);
 });
 it('cancels even if the browser fetch ignores abort',async()=>{
  vi.stubGlobal('fetch',vi.fn(()=>new Promise(()=>{})));const abort=new AbortController();const outcome=connectPortalInline(url,abort.signal,vi.fn()).catch(e=>e);abort.abort();await vi.advanceTimersByTimeAsync(1);
  const settled=await Promise.race([outcome,Promise.resolve('still-hanging')]);expect(settled.name).toBe('AbortError');
 });
 it('retains the server recovery URL after a bounded pending window',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>pending()));const outcome=connectPortalInline(url,new AbortController().signal,vi.fn()).catch(e=>e);await vi.advanceTimersByTimeAsync(46000);
  expect(await outcome).toMatchObject({portalUrl:'/portal?ssid=NXBST-2026'});
 });
 it('only completes after the server confirms AP authorization',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(pending()).mockResolvedValueOnce(new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}})));vi.stubGlobal('fetch',fetcher);
  const outcome=connectPortalInline(url,new AbortController().signal,vi.fn());await vi.advanceTimersByTimeAsync(2000);expect(await outcome).toBe('https://stbook.vn/');expect(fetcher).toHaveBeenCalledTimes(2);
 });
});
it('admits consent once then reads only the same durable status',async()=>{
 const fetcher=vi.fn((..._args:Parameters<typeof fetch>)=>Promise.resolve(new Response(''))).mockResolvedValueOnce(new Response(JSON.stringify({code:'PORTAL_GRANT_PENDING',attemptId:'id',statusUrl:'/api/connect/status?attemptId=id',state:'accepted'}),{status:202})).mockResolvedValueOnce(new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}})));
 vi.stubGlobal('fetch',fetcher);const outcome=connectPortalInline(url+'&portalSessionId=signed',new AbortController().signal,vi.fn());await vi.advanceTimersByTimeAsync(2000);expect(await outcome).toBe('https://stbook.vn/');expect(fetcher.mock.calls[0][1]?.method).toBe('POST');expect(fetcher.mock.calls[1][1]?.method).toBe('GET');expect(new Headers(fetcher.mock.calls[1][1]?.headers).get('X-Portal-Session')).toBe('signed');expect(String(fetcher.mock.calls[1][0])).toContain('/api/connect/status?attemptId=id');
});
it('rejects a foreign status URL before sending source context',async()=>{const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({code:'PORTAL_GRANT_PENDING',statusUrl:'https://attacker.example/status'}),{status:202}));vi.stubGlobal('fetch',fetcher);const outcome=connectPortalInline(url,new AbortController().signal,vi.fn()).catch(e=>e);await vi.advanceTimersByTimeAsync(45001);expect(await outcome).toBeInstanceOf(PortalConnectionError);expect(fetcher).toHaveBeenCalledTimes(1);});
it('observes a ready durable grant within 250ms when the server advertises fast read-only polling',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({code:'PORTAL_GRANT_PENDING',statusUrl:'/api/connect/status?attemptId=id'}),{status:202,headers:{'Retry-After':'1','X-Portal-Poll-After-Ms':'250'}})).mockResolvedValueOnce(new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}})));
 vi.stubGlobal('fetch',fetcher);let target='';const outcome=connectPortalInline(url,new AbortController().signal,vi.fn()).then(value=>{target=value;});
 await vi.advanceTimersByTimeAsync(249);expect(target).toBe('');await vi.advanceTimersByTimeAsync(1);expect(target).toBe('https://stbook.vn/');await outcome;
});
it('stops at the 45s budget even when pending arrives just before the deadline',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>{await new Promise(r=>setTimeout(r,7900));return new Response(JSON.stringify({code:'PORTAL_GRANT_PENDING',statusUrl:'/api/connect/status?attemptId=id'}),{status:202,headers:{'Retry-After':'2'}});}));
 let settled=false;const outcome=connectPortalInline(url,new AbortController().signal,vi.fn()).catch(error=>{settled=true;return error;});
 await vi.advanceTimersByTimeAsync(45000);expect(settled).toBe(true);expect(await outcome).toBeInstanceOf(PortalConnectionError);
});
it('checks a prepared status with GET and never creates another consent POST',async()=>{
 const fetcher=vi.fn((..._args:Parameters<typeof fetch>)=>Promise.resolve(new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}}))));vi.stubGlobal('fetch',fetcher);
 await expect(connectPortalInline('https://wifi.nxbctqg.net/api/connect/status?attemptId=a1&portalSessionId=signed',new AbortController().signal,vi.fn())).resolves.toBe('https://stbook.vn/');
 expect(fetcher.mock.calls[0][1]?.method).toBe('GET');
});
it('keeps phone and the signed session out of the /api/connect URL (audit F-183fb264e2)',async()=>{
 const fetcher=vi.fn((..._args:Parameters<typeof fetch>)=>Promise.resolve(new Response(''))).mockResolvedValueOnce(pending()).mockResolvedValueOnce(new Response(JSON.stringify({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}})));
 vi.stubGlobal('fetch',fetcher);const outcome=connectPortalInline(url+'&phone=0912345678&portalSessionId=signed',new AbortController().signal,vi.fn());await vi.advanceTimersByTimeAsync(3000);
 expect(await outcome).toBe('https://stbook.vn/');
 for(const [endpoint,init] of fetcher.mock.calls){
  expect(String(endpoint)).toBe('https://wifi.nxbctqg.net/api/connect');expect(init?.method).toBe('POST');
  expect(JSON.parse(String(init?.body))).toMatchObject({phone:'0912345678',portalSessionId:'signed',mac:'aa:bb:cc:dd:ee:ff'});
  expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
 }
});
