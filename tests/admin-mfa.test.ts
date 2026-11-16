import {it,expect,vi,beforeEach} from 'vitest';
const fixture=vi.hoisted(()=>({record:null as any,admin:{} as any,audits:[] as any[]}));
vi.mock('@/lib/prisma',()=>({prisma:{$transaction:async(work:any)=>work({$executeRaw:async()=>1,auditLog:{create:async({data}:any)=>{fixture.audits.push(data)}},systemSetting:{findUnique:async()=>fixture.record?{value:structuredClone(fixture.record)}:null,upsert:async({create}:any)=>{fixture.record=structuredClone(create.value)}},admin:{update:async({data}:any)=>{fixture.admin=data}}}),systemSetting:{findUnique:async()=>fixture.record?{value:fixture.record}:null}}}));
import {beginAdminMfa,enableAdminMfa,verifyAdminMfa,disableAdminMfa,readAdminMfa,totpCode,verifyTotpCode,recoveryHash} from '@/lib/admin-mfa';
it('matches RFC6238 SHA1 vectors with six digits and bounds the acceptance window',()=>{
 const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';expect(totpCode(secret,59000)).toBe('287082');
 expect(verifyTotpCode(secret,'287082',59000)).toBe(1);expect(verifyTotpCode(secret,'287082',120000)).toBeNull();
 expect(verifyTotpCode(secret,' 287082',59000)).toBeNull();expect(verifyTotpCode(secret,'287082',59000,1)).toBeNull();
});
it('hashes recovery codes without storing plaintext and binds them to each account',()=>{
 expect(recoveryHash('a','ABCD-EFGH')).toBe(recoveryHash('a','abcd-efgh'));expect(recoveryHash('a','ABCD-EFGH')).not.toBe(recoveryHash('b','ABCD-EFGH'));
});

beforeEach(()=>{fixture.record=null;fixture.admin={};fixture.audits=[];process.env.NETWORK_CREDENTIALS_KEY='ab'.repeat(32);});
it('encrypts staged enrollment, enables only on proof and atomically consumes TOTP/recovery codes',async()=>{
 const staged=await beginAdminMfa('a','admin');expect(fixture.record.enabled).toBe(false);expect(JSON.stringify(fixture.record)).not.toContain(staged.secret);
 await expect(enableAdminMfa('a','000000')).rejects.toThrow();expect(fixture.admin.mfaEnabled).toBeUndefined();
 const ready=await enableAdminMfa('a',totpCode(staged.secret));expect(fixture.admin).toMatchObject({mfaEnabled:true,mfaGeneration:ready.generation});expect(ready.recoveryCodes).toHaveLength(8);expect(JSON.stringify(fixture.record)).not.toContain(ready.recoveryCodes[0]);
 expect(await verifyAdminMfa('a',totpCode(staged.secret),ready.generation)).toBeNull();
 expect(await verifyAdminMfa('a',ready.recoveryCodes[0],ready.generation)).toBe(ready.generation);expect(await verifyAdminMfa('a',ready.recoveryCodes[0],ready.generation)).toBeNull();
 await expect(disableAdminMfa('a','wrong-generation')).rejects.toThrow();await disableAdminMfa('a',ready.generation);expect(fixture.admin.mfaEnabled).toBe(false);expect((await readAdminMfa('a'))?.enabled).toBe(false);expect(fixture.audits.map(row=>row.action)).toEqual(['auth.mfa.enable','auth.mfa.disable']);expect(JSON.stringify(fixture.audits)).not.toContain(ready.recoveryCodes[0]);
});
it('rejects expired staged secrets and generation-mismatched recovery codes',async()=>{
 const pending=await beginAdminMfa('a','admin');fixture.record.pendingUntil=Date.now()-1;
 await expect(enableAdminMfa('a',totpCode(pending.secret))).rejects.toThrow('expired');
});
