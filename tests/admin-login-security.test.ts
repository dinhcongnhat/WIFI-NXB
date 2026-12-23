import {beforeEach,describe,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
import bcrypt from 'bcryptjs';
const m=vi.hoisted(()=>({lookup:vi.fn(),eval:vi.fn(),sign:vi.fn(),mfa:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{admin:{findUnique:m.lookup}}}));
vi.mock('@/lib/redis',()=>({redis:{eval:m.eval}}));
vi.mock('@/lib/auth',()=>({signToken:m.sign}));
vi.mock('@/lib/admin-mfa',()=>({verifyAdminMfa:m.mfa}));
import {POST} from '@/app/api/auth/login/route';
const request=(body:unknown)=>new NextRequest('https://wifi.nxbctqg.net/api/auth/login',{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json','x-forwarded-for':'192.168.2.99'}});
// In-memory stand-in for the Redis scripts: lockout counters per key, and the coarse budget reply.
const store=vi.hoisted(()=>({fails:new Map<string,number>(),locks:new Map<string,number>(),budget:[0,0] as unknown}));
function fakeEval(script:string,_count:number,...args:(string|number)[]){
 if(script.includes("'NX'"))return Promise.resolve('OK');
 if(script.includes("== ARGV[1]"))return Promise.resolve(1);
 if(script.includes("'PTTL', KEYS[1])")&&!script.includes('INCR'))return Promise.resolve(store.locks.get(String(args[0]))??-2);
 if(script.includes("'DEL'")){store.fails.delete(String(args[0]));store.locks.delete(String(args[1]));return Promise.resolve(2);}
 if(script.includes('n % per')){
  const [failKey,lockKey,,per,base,max]=args as [string,string,number,number,number,number];
  const n=(store.fails.get(failKey)??0)+1;store.fails.set(failKey,n);
  if(n%per!==0)return Promise.resolve([n,0]);
  const ms=Math.min(base*2**(n/per-1),max);store.locks.set(lockKey,ms);return Promise.resolve([n,ms]);
 }
 return Promise.resolve(store.budget);
}
beforeEach(()=>{vi.resetAllMocks();store.fails.clear();store.locks.clear();store.budget=[0,0];m.eval.mockImplementation(fakeEval);m.lookup.mockResolvedValue(null);});
describe('admin auth rate enforcement',()=>{
 it('rejects blocked attempts before expensive password lookup and sets a bounded Retry-After',async()=>{
  store.budget=[1,898000];const response=await POST(request({username:'admin',password:'wrong'}));
  expect(response.status).toBe(429);expect(response.headers.get('Retry-After')).toBe('898');expect(m.lookup).not.toHaveBeenCalled();expect(m.sign).not.toHaveBeenCalled();
 });
 it('fails closed generically when the shared rate store fails',async()=>{
  m.eval.mockRejectedValue(Error('redis secret connection'));const response=await POST(request({username:'admin',password:'wrong'}));
  expect(response.status).toBe(503);expect(await response.text()).not.toContain('secret');expect(m.lookup).not.toHaveBeenCalled();
 });
 it('rejects malformed credentials without passing objects into the database',async()=>{
  for(const body of [{username:{equals:'admin'},password:'a'},{username:'admin',password:['a']},{username:'a'.repeat(129),password:'a'}])expect((await POST(request(body))).status).toBe(400);
  expect(m.lookup).not.toHaveBeenCalled();
 });
 it('keeps valid login and its existing cookie contract after charging the shared limiter',async()=>{
  m.lookup.mockResolvedValue({id:'a1',username:'admin',role:'SUPERADMIN',disabled:false,password:await bcrypt.hash('correct',4)});m.sign.mockReturnValue('signed-token');
  const response=await POST(request({username:'admin',password:'correct'}));
  expect(response.status).toBe(200);expect(await response.json()).toMatchObject({success:true,data:{token:'signed-token',username:'admin'}});expect(response.headers.get('set-cookie')).toContain('HttpOnly');
 });
});

it('issues no session until an enrolled administrator supplies valid MFA proof',async()=>{
 m.lookup.mockResolvedValue({id:'a1',username:'admin',role:'SUPERADMIN',disabled:false,password:await bcrypt.hash('correct',4),mfaEnabled:true,mfaGeneration:'g'});
 const pending=await POST(request({username:'admin',password:'correct'}));expect(pending.status).toBe(200);expect(await pending.json()).toMatchObject({data:{mfaRequired:true}});expect(m.sign).not.toHaveBeenCalled();expect(pending.headers.get('set-cookie')).toBeNull();
 m.mfa.mockResolvedValue(null);expect((await POST(request({username:'admin',password:'correct',code:'000000'}))).status).toBe(401);expect(m.sign).not.toHaveBeenCalled();
 m.mfa.mockResolvedValue('g');m.sign.mockReturnValue('full-session');const ready=await POST(request({username:'admin',password:'correct',code:'123456'}));expect(ready.status).toBe(200);expect(m.sign).toHaveBeenCalledWith(expect.objectContaining({mfaGeneration:'g'}));
});

describe('progressive lockout after repeated wrong passwords',()=>{
 const wrong=()=>POST(request({username:'admin',password:'wrong'}));
 beforeEach(async()=>{m.lookup.mockResolvedValue({id:'a1',username:'admin',role:'SUPERADMIN',disabled:false,password:await bcrypt.hash('correct',4)});m.sign.mockReturnValue('signed-token');});
 it('warns before the limit and locks for 3 minutes on the fifth wrong password',async()=>{
  for(let i=1;i<=4;i++){const r=await wrong();expect(r.status).toBe(401);const body=await r.json();expect(body.remaining).toBe(5-i);if(i>=2)expect(body.error).toContain(`Còn ${5-i} lần thử`);}
  const fifth=await wrong();expect(fifth.status).toBe(429);expect(fifth.headers.get('Retry-After')).toBe('180');expect((await fifth.json()).error).toContain('3 phút');
  m.lookup.mockClear();
  const blocked=await POST(request({username:'admin',password:'correct'}));
  expect(blocked.status).toBe(429);expect((await blocked.json()).error).toContain('tạm khóa');expect(m.lookup).not.toHaveBeenCalled();expect(m.sign).not.toHaveBeenCalled();
 });
 it('doubles the lock for each further five failures up to one hour',async()=>{
  const locks:string[]=[];
  for(let round=0;round<7;round++){for(let i=0;i<5;i++){const r=await wrong();if(r.status===429)locks.push(r.headers.get('Retry-After')!);}store.locks.clear();}
  expect(locks).toEqual(['180','360','720','1440','2880','3600','3600']);
 });
 it('counts wrong MFA codes and clears the count after a successful login',async()=>{
  m.lookup.mockResolvedValue({id:'a1',username:'admin',role:'SUPERADMIN',disabled:false,password:await bcrypt.hash('correct',4),mfaEnabled:true,mfaGeneration:'g'});
  m.mfa.mockResolvedValue(null);
  for(let i=0;i<4;i++)expect((await POST(request({username:'admin',password:'correct',code:'000000'}))).status).toBe(401);
  m.mfa.mockResolvedValue('g');expect((await POST(request({username:'admin',password:'correct',code:'123456'}))).status).toBe(200);
  expect(store.fails.size).toBe(0);
  m.mfa.mockResolvedValue(null);expect((await POST(request({username:'admin',password:'correct',code:'000000'}))).status).toBe(401);
 });
 // Five real cost-12 bcrypt checks can exceed the default timeout on a busy runner.
 it.each(['unknown', 'disabled'])('treats %s accounts like wrong passwords', {timeout: 15000}, async kind=>{
  m.lookup.mockResolvedValue(kind === 'disabled' ? {id:'disabled',username:'ghost',disabled:true} : null);
  for(let i=0;i<4;i++)expect((await POST(request({username:'ghost',password:'x'}))).status).toBe(401);
  expect((await POST(request({username:'ghost',password:'x'}))).status).toBe(429);
 });
 it('returns the permissions the interface needs to build the sidebar',async()=>{
  m.lookup.mockResolvedValue({id:'a2',username:'giamsat',role:'OPERATOR',permissions:{monitor:'view',bogus:'edit'},disabled:false,password:await bcrypt.hash('correct',4)});
  const r=await POST(request({username:'giamsat',password:'correct'}));
  expect((await r.json()).data).toMatchObject({role:'OPERATOR',permissions:{monitor:'view'}});
 });
});
