import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({lookup:vi.fn(),rows:new Map<string,any>()}));
vi.mock('node:dns/promises',()=>({lookup:m.lookup}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:async({where}:any)=>m.rows.get(where.key)||null,upsert:async({where,create}:any)=>{m.rows.set(where.key,create);return create;}}}}));
import {syncCampaignDestinationWalledGarden} from '@/lib/network/portal-walled-garden-destination-sync';
let settings:any,client:any,lease:any;
const key='campaignHotspot:owned:conn:site',stateKey='campaignHotspot:destinationDomains:conn:site';
beforeEach(()=>{m.rows.clear();vi.clearAllMocks();process.env.UNIFI_PORTAL_SERVER='192.168.1.253';settings={key:'guest_access',portal_enabled:true,auth:'custom',custom_ip:'192.168.1.253',allowed_subnet_1:'wifi.example.org'};lease=vi.fn(async()=>{});m.lookup.mockResolvedValue([{address:'93.184.215.14',family:4}]);client={siteRequest:vi.fn(async(path:string,method:string,patch:any)=>{if(method==='POST'){Object.assign(settings,patch);return {meta:{rc:'ok'}};}return {data:[{...settings}]};})};});
it('journals exact domain changes before controller writes and recovers ambiguous writes',async()=>{
 const original=client.siteRequest.getMockImplementation();let fail=true;
 client.siteRequest.mockImplementation(async(...args:any[])=>{if(args[1]==='POST'){expect(m.rows.get(stateKey).value.entries).toEqual([{field:'allowed_subnet_2',value:'shop.example.org'}]);const r=await original(...args);if(fail){fail=false;throw Error('timeout');}return r;}return original(...args);});
 await expect(syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease)).rejects.toThrow('timeout');
 await syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease);expect(settings.allowed_subnet_2).toBe('shop.example.org');
 await syncCampaignDestinationWalledGarden(key,client,[],lease);expect(settings.allowed_subnet_2).toBe('');expect(settings.allowed_subnet_1).toBe('wifi.example.org');expect(m.rows.get(stateKey).value.entries).toEqual([]);
});
it('refuses private DNS answers, lost lease and concurrent edits without controller writes',async()=>{
 m.lookup.mockResolvedValue([{address:'10.1.2.3',family:4}]);await syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease);expect(settings.allowed_subnet_2).toBeUndefined();
 m.lookup.mockResolvedValue([{address:'93.184.215.14',family:4}]);lease.mockRejectedValue(Error('lost'));await expect(syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease)).rejects.toThrow();expect(settings.allowed_subnet_2).toBeUndefined();
 lease.mockResolvedValue(undefined);const original=client.siteRequest.getMockImplementation();let reads=0;client.siteRequest.mockImplementation(async(...args:any[])=>{if(args[1]!=='POST'&&++reads===2)settings.allowed_subnet_2='manual.example.org';return original(...args);});await expect(syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease)).rejects.toThrow();expect(settings.allowed_subnet_2).toBe('manual.example.org');
});
it('rejects a controller acknowledgement unless the requested domain is read back',async()=>{
 client.siteRequest.mockImplementation(async(_p:string,method:string)=>method==='POST'?{meta:{rc:'ok'}}:{data:[{...settings}]});await expect(syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease)).rejects.toThrow();expect(m.rows.get(stateKey).value.entries).toHaveLength(1);
});
it('rejects mixed public and private DNS results and caps DNS validation time',async()=>{
 m.lookup.mockResolvedValue([{address:'93.184.215.14',family:4},{address:'fc00::1',family:6}]);await syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease);expect(settings.allowed_subnet_2).toBeUndefined();
 vi.useFakeTimers();try{m.lookup.mockReturnValue(new Promise(()=>{}));const result=syncCampaignDestinationWalledGarden(key,client,['slow.example.org'],lease);await vi.advanceTimersByTimeAsync(2000);await result;expect(settings.allowed_subnet_2).toBeUndefined();}finally{vi.useRealTimers();}
});
it('releases ownership without removing a destination later reserved for the portal or controller',async()=>{
 settings.allowed_subnet_2='shop.example.org';m.rows.set(stateKey,{value:{version:1,scopeKey:key,entries:[{field:'allowed_subnet_2',value:'shop.example.org'}]}});
 await syncCampaignDestinationWalledGarden(key,client,[],lease,['shop.example.org']);expect(settings.allowed_subnet_2).toBe('shop.example.org');expect(m.rows.get(stateKey).value.entries).toEqual([]);
});

it('F-a1a91ee121: a destination that rebinds to a private address loses its slot while other destinations keep syncing',async()=>{
 await syncCampaignDestinationWalledGarden(key,client,['shop.example.org'],lease);expect(settings.allowed_subnet_2).toBe('shop.example.org');
 m.lookup.mockImplementation(async(host:string)=>host==='shop.example.org'?[{address:'192.168.1.10',family:4}]:[{address:'93.184.215.14',family:4}]);
 await syncCampaignDestinationWalledGarden(key,client,['shop.example.org','news.example.org'],lease);
 expect(settings.allowed_subnet_2).not.toBe('shop.example.org');
 expect(Object.values(settings)).toContain('news.example.org');
 expect(m.rows.get(stateKey).value.entries.map((e:any)=>e.value)).toEqual(['news.example.org']);
});
