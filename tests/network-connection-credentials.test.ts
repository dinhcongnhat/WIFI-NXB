import { beforeEach, describe, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({current:null as any,saved:null as any}));
vi.mock('@/lib/prisma',()=>{const tx={$executeRaw:async()=>1,networkConnection:{findUnique:async()=>m.current,findFirst:async()=>m.current,updateMany:async()=>({}),update:async({data}:any)=>(m.saved={...m.current,...data}),create:async({data}:any)=>(m.saved=data)},systemSetting:{upsert:async()=>({})},auditLog:{create:async()=>({})}};return {prisma:{$transaction:(fn:any)=>fn(tx)}};});
import { saveConnection } from '@/lib/network/connections';
import { decryptCredentials, encryptCredentials } from '@/lib/network/secrets';
const actor={id:'a',username:'admin'};
beforeEach(()=>{process.env.NETWORK_CREDENTIALS_KEY='1'.repeat(64);m.current={id:'c1',provider:'MIKROTIK',name:'R',baseUrl:'https://192.168.0.2',encryptedCredentials:encryptCredentials({password:'stored'}),config:{allowInsecure:false},isDefault:true};m.saved=null;});
describe('connection credentials follow their destination (audit F-bcc3380798)',()=>{
  it('keeps stored credentials when the destination is unchanged',async()=>{
    await saveConnection({id:'c1',provider:'MIKROTIK',name:'R',baseUrl:'https://192.168.0.2'},actor);
    expect(decryptCredentials(m.saved.encryptedCredentials).password).toBe('stored');
  });
  it('requires fresh credentials when the origin changes or TLS verification is disabled',async()=>{
    await expect(saveConnection({id:'c1',provider:'MIKROTIK',name:'R',baseUrl:'https://10.9.9.9'},actor)).rejects.toMatchObject({status:400});
    await expect(saveConnection({id:'c1',provider:'MIKROTIK',name:'R',baseUrl:'https://192.168.0.2',config:{allowInsecure:true}},actor)).rejects.toMatchObject({status:400});
    await saveConnection({id:'c1',provider:'MIKROTIK',name:'R',baseUrl:'https://10.9.9.9',credentials:{password:'new'}},actor);
    expect(decryptCredentials(m.saved.encryptedCredentials).password).toBe('new');
  });
});
