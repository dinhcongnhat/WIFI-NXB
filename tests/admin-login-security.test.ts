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
beforeEach(()=>{vi.resetAllMocks();m.eval.mockResolvedValue([0,0]);m.lookup.mockResolvedValue(null);});
describe('admin auth rate enforcement',()=>{
 it('rejects blocked attempts before expensive password lookup and sets a bounded Retry-After',async()=>{
  m.eval.mockResolvedValue([1,898000]);const response=await POST(request({username:'admin',password:'wrong'}));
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
  m.lookup.mockResolvedValue({id:'a1',username:'admin',role:'ADMIN',disabled:false,password:await bcrypt.hash('correct',4)});m.sign.mockReturnValue('signed-token');
  const response=await POST(request({username:'admin',password:'correct'}));
  expect(response.status).toBe(200);expect(await response.json()).toMatchObject({success:true,data:{token:'signed-token',username:'admin'}});expect(response.headers.get('set-cookie')).toContain('HttpOnly');
 });
});

it('issues no session until an enrolled administrator supplies valid MFA proof',async()=>{
 m.lookup.mockResolvedValue({id:'a1',username:'admin',role:'ADMIN',disabled:false,password:await bcrypt.hash('correct',4),mfaEnabled:true,mfaGeneration:'g'});
 const pending=await POST(request({username:'admin',password:'correct'}));expect(pending.status).toBe(200);expect(await pending.json()).toMatchObject({data:{mfaRequired:true}});expect(m.sign).not.toHaveBeenCalled();expect(pending.headers.get('set-cookie')).toBeNull();
 m.mfa.mockResolvedValue(null);expect((await POST(request({username:'admin',password:'correct',code:'000000'}))).status).toBe(401);expect(m.sign).not.toHaveBeenCalled();
 m.mfa.mockResolvedValue('g');m.sign.mockReturnValue('full-session');const ready=await POST(request({username:'admin',password:'correct',code:'123456'}));expect(ready.status).toBe(200);expect(m.sign).toHaveBeenCalledWith(expect.objectContaining({mfaGeneration:'g'}));
});
