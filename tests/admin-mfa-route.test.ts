import {beforeEach,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({identity:vi.fn(),find:vi.fn(),budget:vi.fn(),begin:vi.fn(),enable:vi.fn(),verify:vi.fn(),disable:vi.fn(),regenerate:vi.fn(),read:vi.fn(),sign:vi.fn()}));
vi.mock('@/lib/api-access',async original=>({...await original<any>(),getIdentity:m.identity,withPermission:(_level:any,handler:any)=>handler}));
vi.mock('@/lib/prisma',()=>({prisma:{admin:{findUnique:m.find}}}));
vi.mock('@/lib/redis',()=>({redis:{}}));
vi.mock('@/lib/auth-rate-limit',()=>({adminLoginSource:()=> 'verified',consumeAdminLoginAttempt:m.budget}));
vi.mock('@/lib/auth',()=>({signToken:m.sign}));
vi.mock('bcryptjs',()=>({default:{compare:async(value:string)=>value==='correct'}}));
vi.mock('@/lib/admin-mfa',()=>({adminMfaAvailable:()=>true,beginAdminMfa:m.begin,enableAdminMfa:m.enable,verifyAdminMfa:m.verify,disableAdminMfa:m.disable,regenerateAdminRecoveryCodes:m.regenerate,readAdminMfa:m.read}));
import {GET,POST} from '@/app/api/auth/mfa/route';
const request=(body:any)=>new NextRequest('https://portal.test/api/auth/mfa',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}});
beforeEach(()=>{vi.resetAllMocks();m.identity.mockResolvedValue({id:'a',username:'admin',role:'ADMIN'});m.find.mockResolvedValue({id:'a',disabled:false,password:'hash'});m.budget.mockResolvedValue({allowed:true});m.read.mockResolvedValue({enabled:true,generation:'current',encryptedSecret:'must-not-leak',recoveryHashes:['must-not-leak']});m.sign.mockReturnValue('new-session');});
it('returns MFA status and recovery code count without secrets or recovery codes',async()=>{
 const response=await GET(request({}));expect(await response.json()).toEqual({success:true,data:{available:true,enabled:true,remainingRecoveryCodes:1,totalRecoveryCodes:8}});expect(response.headers.get('Cache-Control')).toBe('no-store');
});
it('requires password reauthentication and rate limit before secret enrollment',async()=>{
 await expect(POST(request({action:'begin',password:'wrong'}))).rejects.toMatchObject({status:401});expect(m.begin).not.toHaveBeenCalled();
 m.budget.mockResolvedValue({allowed:false,unavailable:false,retryAfter:60});expect((await POST(request({action:'begin',password:'correct'}))).status).toBe(429);expect(m.begin).not.toHaveBeenCalled();
});
it('enables only after verification and returns a replacement generation session plus one-time recovery codes',async()=>{
 m.enable.mockResolvedValue({generation:'fresh',recoveryCodes:['one-time']});const response=await POST(request({action:'enable',password:'correct',code:'123456'}));
 expect(response.status).toBe(200);expect(m.enable).toHaveBeenCalledWith('a','123456');expect(m.sign).toHaveBeenCalledWith(expect.objectContaining({mfaGeneration:'fresh'}));expect(response.headers.get('set-cookie')).toContain('HttpOnly');
 expect(await response.json()).toMatchObject({data:{token:'new-session',recoveryCodes:['one-time']}});
});
it('never disables MFA when second factor verification fails',async()=>{
 m.verify.mockResolvedValue(null);await expect(POST(request({action:'disable',password:'correct',code:'invalid'}))).rejects.toMatchObject({status:400});expect(m.disable).not.toHaveBeenCalled();
});
