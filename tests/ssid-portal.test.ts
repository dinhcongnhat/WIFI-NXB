import {afterEach,beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({records:new Map<string,any>(),campaigns:new Map<string,any>(),rows:[] as any[],settings:{} as any,events:[] as string[],failGarden:false,failGuest:false,db:{systemSetting:{findUnique:vi.fn(),upsert:vi.fn()},template:{findUnique:vi.fn(),findFirst:vi.fn()},campaign:{upsert:vi.fn(),findMany:vi.fn(),findFirst:vi.fn(),findUnique:vi.fn()}},garden:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:m.db}));
vi.mock('@/lib/network/portal-walled-garden-sync',()=>({syncPortalWalledGarden:m.garden}));
import {createPortalSsid} from '@/lib/network/ssid-portal';
const request={name:'Marketing',security:'open',portal:{enabled:true,templateId:'t1',redirectUrl:'https://example.com'}};
const connection={id:'conn',isDefault:true,config:{site:'default'}};
let client:any;
beforeEach(()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({status:'ok',mode:'backend'}),{status:200})));
 m.records.clear();m.campaigns.clear();m.rows=[];m.events=[];m.failGarden=false;m.failGuest=false;m.settings={key:'guest_access',auth:'hotspot',portal_enabled:true};
 process.env.CAMPAIGN_HOTSPOT_ENABLED='true';process.env.UNIFI_PORTAL_SERVER='192.168.1.253';process.env.NEXT_PUBLIC_APP_URL='https://wifi.example.com';
 m.db.systemSetting.findUnique.mockImplementation(async({where}:any)=>m.records.has(where.key)?{key:where.key,value:structuredClone(m.records.get(where.key))}:null);
 m.db.systemSetting.upsert.mockImplementation(async({where,create,update}:any)=>{m.records.set(where.key,structuredClone(m.records.has(where.key)?update.value:create.value));return{};});
 m.db.template.findFirst.mockResolvedValue({id:'t1'});m.db.campaign.findFirst.mockResolvedValue({templateId:'t1',redirectUrl:'https://www.nxbctqg.org.vn/'});m.db.campaign.findUnique.mockImplementation(async({where}:any)=>m.campaigns.get(where.id)||null);
 m.db.template.findUnique.mockResolvedValue({id:'t1',publishedRevisionId:'r1',publishedRevision:{id:'r1'}});
 m.db.campaign.upsert.mockImplementation(async({where,create}:any)=>{m.campaigns.set(where.id,{...create,template:{publishedRevision:{id:'r1'}}});return m.campaigns.get(where.id);});
 m.db.campaign.findMany.mockImplementation(async()=>Array.from(m.campaigns.values()));
 m.garden.mockImplementation(async()=>{m.events.push('garden');if(m.failGarden)throw Error('DNS unavailable');});
 client={getSiteId:()=> 'default',createSsid:vi.fn(async(data:any)=>{m.events.push('create');const wlan={_id:'w1',name:data.name,security:data.security,enabled:data.enabled,is_guest:data.isGuest};m.rows.push(wlan);return wlan;}),siteRequest:vi.fn(async(path:string,method:string,patch:any)=>{
 if(method==='PUT'){m.events.push(patch.enabled===true?'enable':patch.enabled===false?'disable':'guest');if(m.failGuest&&patch.is_guest) return{meta:{rc:'ok'}};Object.assign(m.rows.find(w=>path.endsWith(w._id)),patch);return{meta:{rc:'ok'}};}
 if(method==='POST'){m.events.push('portal');Object.assign(m.settings,patch);return{meta:{rc:'ok'}};}
 return{data:structuredClone(path==='rest/wlanconf'?m.rows:[m.settings])};
 })};
});
afterEach(()=>vi.unstubAllGlobals());
const run=(body:any=request)=>createPortalSsid({body,client,connection:connection as any,assertLease:async()=>{}});
it('creates disabled, published website campaign and external portal before enabling last; retries reuse IDs',async()=>{
 const result=await run();expect(result.portal.status).toBe('ready');expect(m.rows).toEqual([{_id:'w1',name:'Marketing',security:'open',enabled:true,is_guest:true}]);
 expect(m.settings).toMatchObject({auth:'custom',custom_ip:'192.168.1.253',portal_enabled:true});expect(m.events).toEqual(['create','portal','garden','guest','enable']);
 expect(Array.from(m.campaigns.values())[0]).toMatchObject({ssid:'Marketing',wlanConfId:'w1',templateId:'t1',portalEnabled:true,active:true});
 m.events=[];await run();expect(m.events).not.toContain('disable');expect(m.events).not.toContain('enable');expect(client.createSsid).toHaveBeenCalledTimes(1);expect(m.campaigns.size).toBe(1);
});
it('rejects draft, password, unsupported connection and foreign guest WLAN without creating a WLAN',async()=>{
 await expect(run({...request,passphrase:'password'})).rejects.toThrow();
 m.db.template.findUnique.mockResolvedValueOnce({id:'t1',publishedRevisionId:null});await expect(run()).rejects.toThrow();
 await expect(createPortalSsid({body:request,client,connection:{...connection,isDefault:false} as any,assertLease:async()=>{}})).rejects.toThrow();
 m.rows.push({_id:'foreign',name:'Other',security:'open',enabled:true,is_guest:true});await expect(run()).rejects.toThrow();expect(client.createSsid).not.toHaveBeenCalled();
});
it('keeps the created WLAN disabled and durable IDs on DNS failure, then recovers without duplicates',async()=>{
 m.failGarden=true;const failed=await run();expect(failed.portal.status).toBe('failed');expect(failed.portal.wlanConfId).toBe('w1');expect(failed.portal.campaignId).toBeTruthy();expect(m.rows[0].enabled).toBe(false);expect(m.events).not.toContain('enable');
 m.failGarden=false;expect((await run()).portal.status).toBe('ready');expect(client.createSsid).toHaveBeenCalledTimes(1);expect(m.campaigns.size).toBe(1);
});
it('fails closed when guest policy readback does not match and never writes DHCP or network settings',async()=>{
 m.failGuest=true;expect((await run()).portal.status).toBe('failed');expect(m.rows[0].enabled).toBe(false);
 expect(client.siteRequest.mock.calls.every(([path]:any)=>path==='rest/wlanconf'||path==='get/setting'||path==='set/setting/guest_access'||path==='rest/wlanconf/w1')).toBe(true);
});
it('recovers an ambiguous disabled controller create without issuing a duplicate create',async()=>{
 client.createSsid.mockImplementationOnce(async(data:any)=>{m.rows.push({_id:'w1',name:data.name,security:'open',enabled:false,is_guest:false});throw Error('socket timeout');});
 expect((await run()).portal.status).toBe('failed');expect((await run()).portal.status).toBe('ready');expect(client.createSsid).toHaveBeenCalledTimes(1);
});
it('stops controller writes when the shared lease is lost before creation',async()=>{
 await expect(createPortalSsid({body:request,client,connection:connection as any,assertLease:async()=>{throw Error('lease lost');}})).rejects.toThrow('lease lost');expect(client.createSsid).not.toHaveBeenCalled();expect(m.events).toEqual([]);
});
it('rejects conflicting retry settings without changing the already working SSID',async()=>{
 await run();m.events=[];await expect(run({...request,portal:{...request.portal,templateId:'different'}})).rejects.toThrow();expect(m.rows[0].enabled).toBe(true);expect(m.events).toEqual([]);expect(client.createSsid).toHaveBeenCalledOnce();
});
it('disables an enabled SSID before repairing portal configuration drift',async()=>{
 await run();m.settings.auth='hotspot';m.events=[];expect((await run()).portal.status).toBe('ready');expect(m.events).toEqual(['disable','portal','garden','guest','enable']);expect(m.settings.auth).toBe('custom');
});
it.each([{name:'ấ'.repeat(20)},{vlanEnabled:true,vlanId:4095},{vlanEnabled:true,vlanId:1.1},{vlanEnabled:true,vlanId:'10'},{vlanEnabled:'yes'},{wlanBand:'7g'},{apGroupIds:['../other']},{apGroupIds:'default'},{hideSsid:'false'},{userGroupId:{id:'x'}},{isolateClients:1}])('validates SSID controller field types before writes: %j',async extra=>{
 await expect(run({...request,...extra})).rejects.toThrow();expect(client.createSsid).not.toHaveBeenCalled();expect(m.events).toEqual([]);
});

it('keeps a new SSID disabled when the configured public HTTPS backend is unavailable and recovers by retry',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('HTTPS unavailable');}));const failure=await run();expect(failure.portal.status).toBe('failed');expect(failure.portal.wlanConfId).toBe('w1');expect(m.rows[0].enabled).toBe(false);expect(m.events).not.toContain('guest');expect(m.events).not.toContain('enable');
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({status:'ok',mode:'backend'}),{status:200})));expect((await run()).portal.status).toBe('ready');expect(client.createSsid).toHaveBeenCalledOnce();
});
it('preserves working broadcast and durable ready state when retry health is temporarily unavailable, then recovers with the same IDs',async()=>{
 const initial=await run();m.events=[];
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({status:'ok',mode:'frontend'}),{status:200})));
 const pending=await run();expect(pending.portal.status).toBe('pending');expect(pending.portal.campaignId).toBe(initial.portal.campaignId);expect(pending.portal.wlanConfId).toBe('w1');expect(m.rows[0].enabled).toBe(true);expect(m.events).not.toContain('disable');expect(m.events).not.toContain('enable');
 const operation=Array.from(m.records.entries()).find(([key])=>key.startsWith('ssidPortal:create:'))![1];expect(operation.status).toBe('ready');
 vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({status:'ok',mode:'backend'}),{status:200})));
 expect((await run()).portal.status).toBe('ready');expect(client.createSsid).toHaveBeenCalledOnce();expect(m.events).not.toContain('disable');
});
it('preserves a working ready SSID during a transient garden retry failure',async()=>{
 await run();m.events=[];m.failGarden=true;const pending=await run();expect(pending.portal.status).toBe('pending');expect(m.rows[0].enabled).toBe(true);expect(m.events).not.toContain('disable');m.failGarden=false;expect((await run()).portal.status).toBe('ready');expect(m.events).not.toContain('disable');
});

it('creates from name and Portal checkbox alone and snapshots defaults across retries',async()=>{
 const body={name:'Marketing',portal:{enabled:true,requestId:'automatic'}};
 const first=await run(body);expect(first.portal.status).toBe('ready');const campaign=Array.from(m.campaigns.values())[0];expect(campaign).toMatchObject({templateId:'t1',redirectUrl:'https://www.nxbctqg.org.vn/'});
 m.db.campaign.findFirst.mockResolvedValue({templateId:'new-template',redirectUrl:'https://example.org/new'});
 const retry=await run(body);expect(retry.portal.campaignId).toBe(first.portal.campaignId);expect(retry.portal.status).toBe('ready');expect(client.createSsid).toHaveBeenCalledOnce();expect(m.campaigns.size).toBe(1);
});
it('does not create a checkbox-only SSID when no published template can be selected',async()=>{
 m.db.campaign.findFirst.mockResolvedValue(null);m.db.template.findFirst.mockResolvedValue(null);await expect(run({name:'Marketing',portal:{enabled:true}})).rejects.toThrow();expect(client.createSsid).not.toHaveBeenCalled();
});

it('recovers a legacy operation without a resolved snapshot from its own campaign',async()=>{
 const original=await run();const [key,operation]=Array.from(m.records.entries()).find(([key])=>key.startsWith('ssidPortal:create:'))!;delete operation.resolved;m.records.set(key,operation);
 m.db.campaign.findFirst.mockResolvedValue({templateId:'new',redirectUrl:'https://example.org/new'});
 const recovered=await run({name:'Marketing',portal:{enabled:true}});expect(recovered.portal.status).toBe('ready');expect(recovered.portal.campaignId).toBe(original.portal.campaignId);expect(m.records.get(key).resolved).toEqual({templateId:'t1',redirectUrl:'https://example.com/'});expect(client.createSsid).toHaveBeenCalledOnce();
});
it('keeps explicit legacy retry settings valid after snapshot support is added',async()=>{
 const original=await run();const [key,operation]=Array.from(m.records.entries()).find(([key])=>key.startsWith('ssidPortal:create:'))!;delete operation.resolved;m.records.set(key,operation);
 expect((await run()).portal.campaignId).toBe(original.portal.campaignId);expect(client.createSsid).toHaveBeenCalledOnce();
});
