import {describe,it,expect,vi,afterEach} from 'vitest';
import Redis from 'ioredis';
import {acquireAdminLoginSlot,consumeAdminLoginAttempt,adminLoginSource,adminLoginLockRemaining,recordAdminLoginFailure,clearAdminLoginFailures,formatLockDuration} from '../src/lib/auth-rate-limit';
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

describe('unsealed source and in-flight verification slot',()=>{
 it('keys unsealed callers per account instead of one global bucket',async()=>{
  const keys:unknown[][]=[];const store={eval:async(_s:string,_n:number,...args:unknown[])=>{keys.push(args.slice(0,2));return [0,0];}};
  await consumeAdminLoginAttempt('alice','unsealed',store);await consumeAdminLoginAttempt('bob','unsealed',store);
  expect(keys[0][1]).not.toBe(keys[1][1]);
 });
 it('admits one verification at a time per account and source',async()=>{
  const held=new Map<unknown,unknown>();
  const store={eval:async(script:string,_n:number,key:unknown,owner:unknown)=>{
   if(script.includes("'NX'")){if(held.has(key))return null;held.set(key,owner);return 'OK';}
   if(held.get(key)===owner){held.delete(key);return 1;}return 0;
  }};
  const first=await acquireAdminLoginSlot('admin','1.1.1.1',store);
  expect(typeof first).toBe('function');
  expect(await acquireAdminLoginSlot('admin','1.1.1.1',store)).toBe('busy');
  expect(typeof await acquireAdminLoginSlot('admin','2.2.2.2',store)).toBe('function');
  await (first as ()=>Promise<void>)();
  expect(typeof await acquireAdminLoginSlot('admin','1.1.1.1',store)).toBe('function');
  expect(await acquireAdminLoginSlot('admin','1.1.1.1',{eval:async()=>{throw Error('down');}})).toBeNull();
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
   const results=await Promise.all(Array.from({length:80},(_,i)=>consumeAdminLoginAttempt('user'+i,'203.0.113.9',redis,{prefix,windowMs:1000})));
   expect(results.filter(r=>r.allowed)).toHaveLength(60);
   expect((await redis.keys(prefix+'*')).length).toBeLessThanOrEqual(61);
   await new Promise(r=>setTimeout(r,1100));expect((await consumeAdminLoginAttempt('user0','203.0.113.9',redis,{prefix,windowMs:1000})).allowed).toBe(true);
  }finally{await redis.quit();}
 });
});

describe('lockout helpers',()=>{
 it('fail closed or report unknown on Redis outages',async()=>{
  const down={eval:async()=>{throw Error('down');}};
  expect(await adminLoginLockRemaining('admin','1.1.1.1',down)).toBeNull();
  expect(await recordAdminLoginFailure('admin','1.1.1.1',down)).toBeNull();
 });
 it('formats lock durations in Vietnamese',()=>{
  expect(formatLockDuration(180)).toBe('3 phút');expect(formatLockDuration(90)).toBe('1 phút 30 giây');expect(formatLockDuration(45)).toBe('45 giây');
 });
});
describe.skipIf(!process.env.AUTH_LIMIT_TEST_REDIS_URL)('progressive lockout on real Redis',()=>{
 it('locks the pair for 3 then 6 minutes, keeps other sources free, and clears on success',async()=>{
  const redis=new Redis(process.env.AUTH_LIMIT_TEST_REDIS_URL!);const user='lock-'+crypto.randomUUID();
  try{
   for(let i=1;i<=4;i++)expect(await recordAdminLoginFailure(user,'1.1.1.1',redis)).toEqual({lockedFor:0,remaining:5-i});
   expect(await recordAdminLoginFailure(user,'1.1.1.1',redis)).toEqual({lockedFor:180,remaining:5});
   const left=await adminLoginLockRemaining(user,'1.1.1.1',redis);expect(left).toBeGreaterThan(170);expect(left).toBeLessThanOrEqual(180);
   expect(await adminLoginLockRemaining(user,'2.2.2.2',redis)).toBe(0);
   for(let i=0;i<4;i++)await recordAdminLoginFailure(user,'1.1.1.1',redis);
   expect((await recordAdminLoginFailure(user,'1.1.1.1',redis))!.lockedFor).toBe(360);
   const keys=await redis.keys('auth:lockout:v1:*');expect(keys.some(k=>k.includes(user)||k.includes('1.1.1.1'))).toBe(false);
   await clearAdminLoginFailures(user,'1.1.1.1',redis);
   expect(await adminLoginLockRemaining(user,'1.1.1.1',redis)).toBe(0);
   expect(await recordAdminLoginFailure(user,'1.1.1.1',redis)).toEqual({lockedFor:0,remaining:4});
   await clearAdminLoginFailures(user,'1.1.1.1',redis);
  }finally{await redis.quit();}
 });
});
