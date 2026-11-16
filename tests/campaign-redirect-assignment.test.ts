import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({rows:new Map<string,any>(),transaction:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:async({where}:any)=>m.rows.get(where.key)||null,upsert:({where,create,update}:any)=>async()=>{const row=m.rows.has(where.key)?{...m.rows.get(where.key),...update}:create;m.rows.set(where.key,row);return row;}},$transaction:m.transaction}}));
vi.mock('@/lib/network/campaign-sessions',()=>({sessionKey:(s:any)=>`session:${s.connectionId}:${s.site}:${s.mac}`,withGuestLease:async(_key:string,work:any)=>work(async()=>{})}));
import {assignCampaignSessionRedirect} from '@/lib/network/campaign-redirect-assignment';
const base:any={campaignId:'c1',connectionId:'conn',site:'s1',wlanId:'w1',ssid:'Open',mac:'aa:bb:cc:dd:ee:ff',apMac:'11:22:33:44:55:66',version:1,state:'active',authorizedAt:1000,expiresAt:999999,authorizationResetEpoch:''};
const policy={version:1,mode:'rotation',targets:[{id:'a',url:'https://one.example'},{id:'b',url:'https://two.example'},{id:'c',url:'https://three.example'}]};
beforeEach(()=>{m.rows.clear();m.transaction.mockImplementation(async ops=>{for(const op of ops)await op();});});
it('rotates each successful device consent and persists a stable assignment across retries and campaign switches',async()=>{
 const assign=(s:any)=>assignCampaignSessionRedirect(s,policy,'fallback',async()=>{});
 expect(await assign(base)).toBe('https://one.example/');
 expect(await assign(base)).toBe('https://one.example/');
 expect(await assign({...base,authorizedAt:2000})).toBe('https://two.example/');
 expect(await assign({...base,mac:'bb:bb:cc:dd:ee:ff'})).toBe('https://one.example/');
 expect(await assign({...base,campaignId:'c2',authorizedAt:3000})).toBe('https://one.example/');
 expect(await assign({...base,authorizedAt:4000})).toBe('https://three.example/');
 expect(await assign({...base,authorizedAt:5000})).toBe('https://one.example/');
});
it('uses the accepted consent time for scheduled redirects even after delayed proof',async()=>{
 expect(await assignCampaignSessionRedirect({...base,authorizedAt:Date.parse('2026-11-10T04:59:00Z')},{version:1,mode:'schedule',targets:[{id:'a',url:'https://morning.example',startTime:'06:00',endTime:'12:00'},{id:'b',url:'https://afternoon.example',startTime:'12:00',endTime:'18:00'}]},'fallback',async()=>{})).toBe('https://morning.example/');
});
it('does not consume a rotation when the durable transaction fails',async()=>{
 m.transaction.mockRejectedValueOnce(Error('DB unavailable'));
 await expect(assignCampaignSessionRedirect(base,policy,'fallback',async()=>{})).rejects.toThrow('DB unavailable');
 expect(await assignCampaignSessionRedirect({...base,authorizedAt:2000},policy,'fallback',async()=>{})).toBe('https://one.example/');
});
