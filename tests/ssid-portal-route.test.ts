import {beforeEach,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({role:'SUPERADMIN',permissions:undefined as any,create:vi.fn(),legacy:vi.fn(),set:vi.fn(),eval:vi.fn(),auditCreate:vi.fn(),auditUpdate:vi.fn(),findOperations:vi.fn(),readSsid:vi.fn(),login:vi.fn()}));
vi.mock('@/lib/api-access',()=>({AccessError:class extends Error{constructor(public status:number,message:string){super(message);}},getIdentity:async()=>({id:'a',username:'admin',role:m.role,permissions:m.permissions}),withPermission:(_level:string,handler:any)=>async(...args:any[])=>m.role==='VIEWER'?new Response(null,{status:403}):handler(...args)}));
vi.mock('@/lib/settings',()=>({getUnifiClientFromRequest:async()=>({login:m.login,getSsidById:m.readSsid,getSiteId:()=> 'default'})}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:async()=>({id:'conn',isDefault:true,config:{site:'default'}})}));
vi.mock('@/lib/network/legacy-mutation',()=>({legacyMutation:()=>m.legacy}));
vi.mock('@/lib/network/ssid-portal',()=>({createPortalSsid:m.create}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set,eval:m.eval}}));
vi.mock('@/lib/prisma',()=>({prisma:{auditLog:{create:m.auditCreate,update:m.auditUpdate},systemSetting:{findMany:m.findOperations}}}));
import {POST} from '@/app/api/unifi/ssids/route';
const req=(data:any)=>new NextRequest('https://app.test/api/unifi/ssids',{method:'POST',body:JSON.stringify(data)});
beforeEach(()=>{vi.clearAllMocks();m.role='SUPERADMIN';m.permissions=undefined;m.findOperations.mockResolvedValue([]);m.readSsid.mockResolvedValue({_id:'w1',name:'Marketing',security:'open',isGuest:true});m.set.mockResolvedValue('OK');m.eval.mockResolvedValue(1);m.auditCreate.mockResolvedValue({id:'audit'});m.auditUpdate.mockResolvedValue({});m.create.mockResolvedValue({data:{_id:'w1'},portal:{status:'ready',campaignId:'c1',wlanConfId:'w1'}});m.legacy.mockResolvedValue(new Response('{}'));});
it('routes managed creates through audit and returns verified only for a ready portal',async()=>{
 let response=await POST(req({action:'create',name:'Marketing',portal:{enabled:true}}));expect(response.status).toBe(200);expect(await response.json()).toMatchObject({success:true,status:'verified',auditId:'audit',portal:{status:'ready'}});expect(m.legacy).not.toHaveBeenCalled();
 m.create.mockResolvedValueOnce({data:{_id:'w1',enabled:false},portal:{status:'failed',campaignId:'c1',wlanConfId:'w1',message:'DNS failed'}});
 response=await POST(req({action:'create',portal:{enabled:true}}));expect(response.status).toBe(409);expect(await response.json()).toMatchObject({success:false,status:'failed',portal:{wlanConfId:'w1',campaignId:'c1'}});
});
it('blocks read-only users, a busy lease and unavailable audit storage before mutation',async()=>{
 m.role='VIEWER';expect((await POST(req({action:'create',portal:{enabled:true}}))).status).toBe(403);expect(m.create).not.toHaveBeenCalled();m.role='SUPERADMIN';
 m.set.mockResolvedValueOnce(null);expect((await POST(req({action:'create',portal:{enabled:true}}))).status).toBe(409);expect(m.create).not.toHaveBeenCalled();
 m.auditCreate.mockRejectedValueOnce(Error('DB unavailable'));expect((await POST(req({action:'create',portal:{enabled:true}}))).status).toBe(500);expect(m.create).not.toHaveBeenCalled();
});
it('requires campaign edit before a network operator can create a portal SSID (F-175960cbe1)',async()=>{
 m.role='OPERATOR';m.permissions={unifi:'edit',campaigns:'view'};
 await expect(POST(req({action:'create',name:'Marketing',portal:{enabled:true}}))).rejects.toMatchObject({status:403});expect(m.create).not.toHaveBeenCalled();
});
it('keeps legacy create dispatch and rejects unsupported portal update instead of silently forwarding it',async()=>{
 await POST(req({action:'create',name:'Normal',portal:{enabled:false}}));expect(m.legacy).toHaveBeenCalledOnce();
 expect((await POST(req({action:'update',id:'w1',portal:{enabled:true}}))).status).toBe(400);expect(m.create).not.toHaveBeenCalled();
});

it('prevents the raw enable endpoint from broadcasting a failed managed portal WLAN',async()=>{
 m.findOperations.mockResolvedValue([{value:{wlanConfId:'w1',status:'failed',campaignId:'c1'}}]);
 const response=await POST(req({action:'enable',id:'w1'}));expect(response.status).toBe(409);expect(m.legacy).not.toHaveBeenCalled();
 expect(await response.json()).toMatchObject({success:false,portal:{status:'failed',wlanConfId:'w1',campaignId:'c1'}});
});

it('rejects a new guest SSID without a published website portal instead of activating the UniFi splash',async()=>{
 const response=await POST(req({action:'create',name:'Guest',isGuest:true}));expect(response.status).toBe(400);expect(m.legacy).not.toHaveBeenCalled();
});

it('protects ready managed SSIDs from edits that orphan their campaign while permitting unchanged values and disabling',async()=>{
 m.findOperations.mockResolvedValue([{value:{wlanConfId:'w1',status:'ready',campaignId:'c1'}}]);
 for(const patch of [{name:'Renamed'},{security:'wpapsk'},{isGuest:false},{passphrase:'password'},{wpa3Transition:true}])expect((await POST(req({action:'update',id:'w1',...patch}))).status).toBe(400);
 expect(m.legacy).not.toHaveBeenCalled();
 expect((await POST(req({action:'update',id:'w1',name:'Marketing',security:'open',isGuest:true,enabled:false}))).status).toBe(200);expect(m.legacy).toHaveBeenCalledOnce();
});
