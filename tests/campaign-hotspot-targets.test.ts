import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m=vi.hoisted(()=>({tick:vi.fn(),resolve:vi.fn(),request:vi.fn(),db:{campaign:{create:vi.fn(),findUnique:vi.fn(),update:vi.fn()}}}));
vi.mock('@/lib/network/campaign-hotspot-worker',()=>({runCampaignHotspotTick:m.tick}));
vi.mock('@/lib/prisma',()=>({prisma:m.db}));vi.mock('@/lib/auth',()=>({authenticateRequest:()=>({id:'admin'})}));
vi.mock('@/lib/api-access',()=>({withPermission:(_level:any,handler:any)=>handler}));vi.mock('@/lib/network/connections',()=>({resolveConnection:m.resolve}));
vi.mock('@/lib/settings',()=>({getUnifiClientFromRequest:async()=>({login:async()=>{},getWlanConfs:async()=>[{_id:'w1',name:'Open'}],getSiteId:()=> 's1'})}));
vi.mock('@/lib/network/legacy-mutation',()=>({legacyMutation:(_p:any,h:any)=>h}));
vi.mock('@/lib/unifi',()=>({UnifiClient:class{login=async()=>({});siteRequest=m.request;}}));
import { POST as create } from '@/app/api/campaigns/route';
import { PUT as update } from '@/app/api/campaigns/[id]/route';
import { GET as ssids } from '@/app/api/unifi/ssids/route';
const data={name:'Campaign',ssid:'Open',templateId:'t',startTime:'2026-10-28T12:00:00Z',endTime:'2026-10-29T12:00:00Z',wlanConfId:'w1',unifiSite:'s1',active:true};
const req=(body:any)=>new NextRequest('https://app/api/campaigns',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'}});
beforeEach(()=>{vi.resetAllMocks();process.env.CAMPAIGN_HOTSPOT_ENABLED='true';m.resolve.mockResolvedValue({id:'conn',baseUrl:'https://controller',credentials:{},config:{site:'s1',sites:['s2']},isDefault:true});m.request.mockResolvedValue({data:[{_id:'w1',name:'Open',security:'open',enabled:true}]});m.db.campaign.create.mockImplementation(async({data}:any)=>data);m.db.campaign.update.mockImplementation(async({data}:any)=>data);m.db.campaign.findUnique.mockResolvedValue(data);});
describe('campaign targets',()=>{
 it('returns the actual resolved site with SSID choices',async()=>{expect(await(await ssids(new NextRequest('https://app/api/unifi/ssids'))).json()).toMatchObject({success:true,site:'s1'});});
 it('derives missing site from the configured connection and validates exact WLAN identity',async()=>{
  const response=await create(req({...data,unifiSite:undefined}));expect(response.status).toBe(201);expect((await response.json()).data.unifiSite).toBe('s1');
  for(const patch of [{unifiSite:'unknown'},{ssid:'Forged'},{wlanConfId:'other'}])expect((await create(req({...data,...patch}))).status).toBe(400);
 });
 it('persists reassigned site and WLAN on edit and rejects forged edit targets',async()=>{
  const response=await update(req({...data,unifiSite:'s2'}),{params:Promise.resolve({id:'c'})});expect(response.status).toBe(200);expect((await response.json()).data).toMatchObject({unifiSite:'s2',wlanConfId:'w1'});
  expect((await update(req({ssid:'Forged'}),{params:Promise.resolve({id:'c'})})).status).toBe(400);
 });
 it('allows disabling without a controller and preserves legacy creation when feature disabled',async()=>{
  m.resolve.mockRejectedValue(Error('offline'));expect((await update(req({active:false}),{params:Promise.resolve({id:'c'})})).status).toBe(200);
  process.env.CAMPAIGN_HOTSPOT_ENABLED='false';expect((await create(req({...data,unifiSite:'legacy-site',ssid:'Legacy'}))).status).toBe(201);
 });
});

it('requests portal synchronization after saving a selected template campaign',async()=>{await create(req(data));expect(m.tick).toHaveBeenCalledTimes(1);expect(m.db.campaign.create.mock.invocationCallOrder[0]).toBeLessThan(m.tick.mock.invocationCallOrder[0]);await update(req(data),{params:Promise.resolve({id:'c'})});expect(m.tick).toHaveBeenCalledTimes(2);});

it('reports portal readiness separately from saving the campaign',async()=>{
 m.tick.mockResolvedValueOnce({siteReady:{s1:true}});expect(await(await create(req(data))).json()).toMatchObject({success:true,portalSync:'ready'});
 m.tick.mockResolvedValueOnce({siteReady:{s1:false}});expect(await(await create(req(data))).json()).toMatchObject({success:true,portalSync:'pending'});
});

it('saves normalized redirect policies and rejects more than three targets on create and update',async()=>{
 const redirectPolicy={version:1,mode:'rotation',targets:[{id:'a',url:'one.example'},{id:'b',url:'https://two.example'}]};
 const created=await create(req({...data,redirectPolicy}));expect(created.status).toBe(201);expect((await created.json()).data.redirectPolicy).toMatchObject({targets:[{id:'a',url:'https://one.example/'},{id:'b',url:'https://two.example/'}]});
 const invalid={...redirectPolicy,targets:Array.from({length:4},(_,i)=>({id:String(i),url:'https://example.org'}))};
 expect((await create(req({...data,redirectPolicy:invalid}))).status).toBe(400);
 expect((await update(req({redirectPolicy:invalid}),{params:Promise.resolve({id:'c'})})).status).toBe(400);
 const edited=await update(req({redirectPolicy}),{params:Promise.resolve({id:'c'})});expect((await edited.json()).data.redirectPolicy.mode).toBe('rotation');
});

it('reports destination readiness independently from portal readiness',async()=>{
 m.tick.mockResolvedValueOnce({siteReady:{s1:true},destinationReady:{s1:false}});
 expect(await(await create(req(data))).json()).toMatchObject({portalSync:'ready',destinationSync:'pending'});
 m.tick.mockResolvedValueOnce({siteReady:{s1:true},destinationReady:{s1:true}});
 expect(await(await update(req(data),{params:Promise.resolve({id:'c'})})).json()).toMatchObject({destinationSync:'ready'});
});

it('keeps enabled policies to three total destinations including fallback',async()=>{
 const redirectPolicy={version:1,mode:'schedule',targets:[{id:'a',url:'https://one.example',startTime:'06:00',endTime:'12:00'}]};
 const created=await create(req({...data,redirectPolicy,redirectUrl:'https://fourth.example'}));expect((await created.json()).data.redirectUrl).toBe('https://one.example/');
 const edited=await update(req({redirectPolicy,redirectUrl:'https://fourth.example'}),{params:Promise.resolve({id:'c'})});expect((await edited.json()).data.redirectUrl).toBe('https://one.example/');
 m.db.campaign.findUnique.mockResolvedValue({...data,redirectPolicy});
 const fallbackOnly=await update(req({redirectUrl:'https://fourth.example'}),{params:Promise.resolve({id:'c'})});expect((await fallbackOnly.json()).data.redirectUrl).toBe('https://one.example/');
});

it('returns saved campaigns as pending when background reconciliation is slow or fails',async()=>{
 vi.useFakeTimers();
 try{
  m.tick.mockReturnValueOnce(new Promise(()=>{}));
  const saving=create(req(data));await vi.advanceTimersByTimeAsync(1500);
  expect(await(await saving).json()).toMatchObject({success:true,portalSync:'pending',destinationSync:'pending'});
  m.tick.mockRejectedValueOnce(Error('controller offline'));
  expect(await(await update(req(data),{params:Promise.resolve({id:'c'})})).json()).toMatchObject({success:true,portalSync:'pending',destinationSync:'pending'});
 }finally{vi.useRealTimers();}
});
