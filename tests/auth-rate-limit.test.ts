import {describe,it,expect,vi,afterEach} from 'vitest';
import Redis from 'ioredis';
import {consumeAdminLoginAttempt,adminLoginSource} from '../src/lib/auth-rate-limit';
const env={CAPPORT_PROXY_TOKEN:'a'.repeat(64)};
const request=(headers:Record<string,string>={})=>new Request('https://wifi.nxbctqg.net/api/auth/login',{headers});
afterEach(()=>vi.useRealTimers());
describe('admin login trust and outage behavior',()=>{
 it('uses only a valid proxy seal and groups arbitrary forwarded headers into the unknown-source bucket',()=>{
  expect(adminLoginSource(request({'x-forwarded-for':'192.168.2.1','x-real-ip':'192.168.2.1'}),env)).toBe('unsealed');
  expect(adminLoginSource(request({'x-portal-proxy-token':env.CAPPORT_PROXY_TOKEN,'x-portal-client-ip':'192.168.2.1','x-portal-proto':'https','x-portal-authority':'wifi.nxbctqg.net'}),env)).toBe('192.168.2.1');
  expect(adminLoginSource(request({'x-portal-proxy-token':'bad','x-portal-client-ip':'192.168.2.2'}),env)).toBe('unsealed');
 });
 it('fails closed on Redis outages or malformed replies',async()=>{
  for(const evalFn of [async()=>{throw Error('secret infrastructure data');},async()=>null,async()=>[0,-1]]){
   expect(await consumeAdminLoginAttempt('admin','unsealed',{eval:evalFn})).toEqual({allowed:false,unavailable:true,retryAfter:5});
  }
 });
 it('bounds Redis outage latency without authenticating',async()=>{
  vi.useFakeTimers();const pending=consumeAdminLoginAttempt('admin','unsealed',{eval:async()=>new Promise(()=>{})});
  await vi.advanceTimersByTimeAsync(1500);expect(await pending).toEqual({allowed:false,unavailable:true,retryAfter:5});
 });
});

describe.skipIf(!process.env.AUTH_LIMIT_TEST_REDIS_URL)('atomic Redis admin login limits',()=>{
 it('admits exactly 10 of 40 concurrent attempts for the same normalized account across distinct sources',async()=>{
  const redis=new Redis(process.env.AUTH_LIMIT_TEST_REDIS_URL!);
  const prefix='auth-test:'+crypto.randomUUID()+':';
  try{
   const result=await Promise.all(Array.from({length:40},(_,i)=>consumeAdminLoginAttempt(i%2?' ADMIN ':'admin','192.168.2.'+i,redis,{prefix})));
   expect(result.filter(r=>r.allowed)).toHaveLength(10);expect(result.filter(r=>!r.allowed).every(r=>r.retryAfter>0&&!r.unavailable)).toBe(true);
   const keys=await redis.keys(prefix+'*');expect(keys.some(key=>key.includes('admin')||key.includes('192.168.'))).toBe(false);
   for(const key of keys)expect(await redis.pttl(key)).toBeGreaterThan(0);
  }finally{await redis.quit();}
 });
 it('blocks password spraying from one source and starts a new window only after expiry',async()=>{
  const redis=new Redis(process.env.AUTH_LIMIT_TEST_REDIS_URL!);const prefix='auth-test:'+crypto.randomUUID()+':';
  try{
   const results=await Promise.all(Array.from({length:80},(_,i)=>consumeAdminLoginAttempt('user'+i,'unsealed',redis,{prefix,windowMs:1000})));
   expect(results.filter(r=>r.allowed)).toHaveLength(60);
   expect((await redis.keys(prefix+'*')).length).toBeLessThanOrEqual(61);
   await new Promise(r=>setTimeout(r,1100));expect((await consumeAdminLoginAttempt('user0','unsealed',redis,{prefix,windowMs:1000})).allowed).toBe(true);
  }finally{await redis.quit();}
 });
});
