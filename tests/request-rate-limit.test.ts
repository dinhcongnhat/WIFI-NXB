import {describe,expect,it,vi,afterEach} from 'vitest';
import Redis from 'ioredis';
import {consumeRequestBudget,REQUEST_LIMITS,withSourceRateLimit} from '@/lib/request-rate-limit';
afterEach(()=>{vi.unstubAllEnvs();});
const sealed=(ip:string)=>new Request('https://wifi.nxbctqg.net/api/connect',{method:'POST',headers:{'x-portal-proxy-token':'t'.repeat(40),'x-portal-client-ip':ip,'x-portal-proto':'https','x-portal-authority':'wifi.nxbctqg.net'}});
describe('request budgets',()=>{
 it('fails open when Redis errors, hangs or answers nonsense',async()=>{
  expect(await consumeRequestBudget('portalWrite','192.168.20.5',{eval:async()=>{throw Error('down');}})).toEqual({allowed:true,retryAfter:0});
  expect(await consumeRequestBudget('portalWrite','192.168.20.5',{eval:async()=>'x'})).toEqual({allowed:true,retryAfter:0});
  vi.useFakeTimers();const pending=consumeRequestBudget('admin','user',{eval:()=>new Promise(()=>{})});await vi.advanceTimersByTimeAsync(300);
  expect(await pending).toEqual({allowed:true,retryAfter:0});vi.useRealTimers();
 });
 it('refuses past the bucket limit with a Retry-After',async()=>{
  expect(await consumeRequestBudget('portalWrite','ip',{eval:async()=>[REQUEST_LIMITS.portalWrite,40000]})).toEqual({allowed:true,retryAfter:40});
  expect(await consumeRequestBudget('portalWrite','ip',{eval:async()=>[REQUEST_LIMITS.portalWrite+1,40000]})).toEqual({allowed:false,retryAfter:40});
 });
 it('never limits unsealed requests or when disabled',async()=>{
  vi.stubEnv('REQUEST_RATE_LIMIT_ENABLED','true');vi.stubEnv('CAPPORT_PROXY_TOKEN','t'.repeat(40));
  const handler=vi.fn(async()=>new Response('ok'));
  const route=withSourceRateLimit('portalWrite',handler);
  expect((await route(new Request('https://wifi.nxbctqg.net/api/connect',{method:'POST',headers:{'x-forwarded-for':'1.2.3.4'}}))).status).toBe(200);
  vi.stubEnv('REQUEST_RATE_LIMIT_ENABLED','false');
  expect((await route(sealed('192.168.20.5'))).status).toBe(200);
  expect(handler).toHaveBeenCalledTimes(2);
 });
});
describe.skipIf(!process.env.AUTH_LIMIT_TEST_REDIS_URL)('request budgets on real Redis',()=>{
 it('admits exactly the limit per subject per minute and keeps subjects apart',async()=>{
  const redis=new Redis(process.env.AUTH_LIMIT_TEST_REDIS_URL!);
  try{
   const ip='10.9.'+Math.floor(Math.random()*250)+'.'+Math.floor(Math.random()*250);
   const results=await Promise.all(Array.from({length:REQUEST_LIMITS.portalWrite+10},()=>consumeRequestBudget('portalWrite',ip,redis)));
   expect(results.filter(r=>r.allowed)).toHaveLength(REQUEST_LIMITS.portalWrite);
   expect((await consumeRequestBudget('portalWrite',ip+'1',redis)).allowed).toBe(true);
   expect(results.find(r=>!r.allowed)!.retryAfter).toBeLessThanOrEqual(60);
  }finally{await redis.quit();}
 });
});
