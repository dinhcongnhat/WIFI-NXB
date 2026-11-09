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
