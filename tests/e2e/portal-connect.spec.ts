import {NextRequest} from 'next/server';
import {portalConnectionPending} from '../../src/lib/network/portal-connection-pending';
import {test,expect} from '@playwright/test';
import {createServer,type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createPresetDocument} from '../../src/lib/template-presets';
import {wifiConnectionSuccess} from '../../src/lib/network/portal-success';
let website:Server;
let destination:string;
// A real destination server also exercises redirected requests that bypass browser route mocks.
test.beforeAll(async()=>{
 website=createServer((_request,response)=>{response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});response.end('<h1>Website Nhà xuất bản</h1>');});
 await new Promise<void>(resolve=>website.listen(0,'127.0.0.1',resolve));
 destination=`http://127.0.0.1:${(website.address() as AddressInfo).port}/configured-destination`;
});
test.afterAll(async()=>{await new Promise<void>((resolve,reject)=>website.close(error=>error?reject(error):resolve()));});
test('Mẫu 4 without extra gates connects once and goes straight to the configured website',async({page})=>{
 const layout=createPresetDocument('trien-lam');for(const variant of Object.values(layout.variants))for(const node of Object.values(variant.flow))if(node)node.element.enabled=false;
 let connects=0;const mutations:string[]=[];const context='mac=aa:bb:cc:dd:ee:ff&apMac=11:22:33:44:55:66&ssid=TEST+WIFI+MARKETING&unifiSite=s1';const redirect=wifiConnectionSuccess(destination);
 await page.route('**/api/**',async r=>{const u=new URL(r.request().url());if(r.request().method()!=='GET')mutations.push(u.pathname);if(u.pathname==='/api/portal')return r.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',apMac:'11:22:33:44:55:66',ssid:'TEST WIFI MARKETING',unifiSite:'s1',device:'mobile'},campaignId:'c1',portalSessionId:'signed-test',redirectUrl:destination}}});if(u.pathname==='/api/connect'){connects++;expect(u.searchParams.get('portalSessionId')).toBe('signed-test');const response=wifiConnectionSuccess(destination,new Request(r.request().url(),{headers:r.request().headers()}));return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});}return r.fulfill({json:{success:true,data:[]}});});
 await page.goto('/portal?'+context);await expect(page.locator('[data-screen="portal"]')).toBeVisible();await expect(page.locator('[data-flow-content]')).toHaveCount(0);await page.locator('button.portal-connect-button').click();await expect(page).toHaveURL(destination,{timeout:10000});await expect(page.getByRole('heading',{name:'Website Nhà xuất bản'})).toBeVisible();await expect(page.getByRole('link',{name:'Tiếp tục',exact:true})).toHaveCount(0);expect(connects).toBe(1);expect(mutations).toEqual(['/api/connect']);
});

test('the connection redirect works without JavaScript in the captive browser',async({browser,baseURL})=>{
 const context=await browser.newContext({javaScriptEnabled:false});const page=await context.newPage();
 const redirect=wifiConnectionSuccess(destination);
 await page.route('**/api/connect?**',route=>route.fulfill({status:redirect.status,headers:Object.fromEntries(redirect.headers),body:''}));
 await page.goto(baseURL+'/api/connect?portalSessionId=verified-test');
 await expect(page).toHaveURL(destination);
 await expect(page.getByRole('heading',{name:'Website Nhà xuất bản'})).toBeVisible();
 await context.close();
});

test('an accepted delayed grant shows progress and reaches the target without a second user click',async({page})=>{
 const layout=createPresetDocument('trien-lam');for(const variant of Object.values(layout.variants))for(const node of Object.values(variant.flow))if(node)node.element.enabled=false;
 let checks=0;
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/api/portal')return route.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',unifiSite:'s1'},campaignId:'c1',portalSessionId:'signed-test'}}});
  if(url.pathname==='/api/connect'){
   checks++;const request=new NextRequest(url,{headers:route.request().headers()});const response=checks<3?portalConnectionPending(request):wifiConnectionSuccess(destination,request);
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
  }
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=Open&unifiSite=s1');await page.locator('button.portal-connect-button').click();
 await expect(page.locator('[data-inline-connect-progress]')).toBeVisible();expect(new URL(page.url()).pathname).toBe('/portal');
 await expect(page).toHaveURL(destination,{timeout:20000});await expect(page.getByRole('heading',{name:'Website Nhà xuất bản'})).toBeVisible();expect(checks).toBe(3);
});

test('a background portal poll cannot replace the connecting page with a server error during navigation',async({page})=>{
 const layout=createPresetDocument('trien-lam');for(const variant of Object.values(layout.variants))for(const node of Object.values(variant.flow))if(node)node.element.enabled=false;
 let polls=0,heldPolls=0,holdPoll=false,errors=0;let failPoll!:()=>void;const pollFailure=new Promise<void>(r=>{failPoll=r;});
 await page.exposeFunction('recordPortalError',()=>{errors++;});
 await page.addInitScript(()=>{
  new MutationObserver(()=>{if(document.querySelector('[role="alert"]')?.textContent?.includes('Lỗi kết nối máy chủ'))(window as any).recordPortalError();}).observe(document,{subtree:true,childList:true,characterData:true});
 });
 await page.route('**/api/**',async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/api/portal'){
   polls++;if(holdPoll){heldPolls++;await pollFailure;try{await route.abort('failed');}catch{}return;}
   return route.fulfill({json:{success:true,data:{layout,connectionPending:true,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',unifiSite:'s1',device:'mobile'},campaignId:'c1',portalSessionId:'signed-test'}}});
  }
  if(u.pathname==='/api/connect'){
   failPoll();await new Promise(r=>setTimeout(r,500));const response=wifiConnectionSuccess(destination,new Request(route.request().url(),{headers:route.request().headers()}));return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
  }
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=Open&unifiSite=s1');await expect(page.locator('button.portal-connect-button')).toBeVisible();holdPoll=true;await expect.poll(()=>heldPolls).toBeGreaterThan(0);
 await page.locator('button.portal-connect-button').click();await expect(page).toHaveURL(destination,{timeout:10000});expect(errors).toBe(0);
});

test('initial portal loading recovers automatically from a network failure and a transient HTML gateway error',async({page})=>{
 const layout=createPresetDocument('trien-lam');for(const v of Object.values(layout.variants))for(const n of Object.values(v.flow))if(n)n.element.enabled=false;
 let reads=0,grants=0;
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/portal'){
   reads++;if(reads===1)return route.abort('failed');if(reads===2)return route.fulfill({status:503,contentType:'text/html',body:'Temporary gateway failure'});
   return route.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',unifiSite:'s1',device:'mobile'},portalSessionId:'signed-test'}}});
  }
  if(path==='/api/connect')grants++;return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=Open&unifiSite=s1');await expect(page.locator('[data-screen="portal"]')).toBeVisible({timeout:15000});expect(reads).toBe(3);expect(grants).toBe(0);await expect(page.locator('p[role="alert"]')).toHaveCount(0);
});
test('persistent portal failures stop retrying and show an actionable recovery message',async({page})=>{
 await page.addInitScript(()=>{const original=window.fetch;(window as any).portalResponses=0;window.fetch=async(...args)=>{const result=await original(...args);if(String(args[0]).includes('/api/portal?'))(window as any).portalResponses++;return result;};});
 await page.route('**/api/portal?**',r=>r.fulfill({status:503,contentType:'text/html',body:'Unavailable'}));
 await page.goto('/portal?ssid=Open&unifiSite=s1');await expect(page.locator('p[role="alert"]')).toContainText('Chưa tải được trang WiFi',{timeout:15000});expect(await page.evaluate(()=>(window as any).portalResponses)).toBe(3);await expect(page.getByRole('button',{name:'Thử lại',exact:true})).toBeVisible();
});

test('visible discovery recovers into the landing page and connection progress stays inline',async({page})=>{
 const layout=createPresetDocument('trien-lam');for(const v of Object.values(layout.variants))for(const n of Object.values(v.flow))if(n)n.element.enabled=false;
 let release!:()=>void;const landingReady=new Promise<void>(resolve=>{release=resolve;});let grants=0,connectingVisible=false;
 await page.exposeFunction('recordConnectingProgress',()=>{connectingVisible=true;});
 await page.addInitScript(()=>new MutationObserver(()=>{if(document.querySelector('[data-inline-connect-progress] [role="progressbar"]'))(window as any).recordConnectingProgress();}).observe(document,{subtree:true,childList:true}));
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/portal'){await landingReady;return route.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',unifiSite:'s1',device:'mobile'},portalSessionId:'signed-test'}}});}
  if(path==='/api/connect'){grants++;await new Promise(resolve=>setTimeout(resolve,1200));const response=wifiConnectionSuccess(destination,new Request(route.request().url(),{headers:route.request().headers()}));return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});}
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=Open&unifiSite=s1');
 await expect(page.getByRole('heading',{name:'Đang xác minh kết nối WiFi'})).toBeVisible();
 await expect(page.getByRole('status')).toContainText('Đang mở trang WiFi');
 await expect(page.getByRole('progressbar')).toHaveCount(0);expect(grants).toBe(0);
 release();await expect(page.locator('[data-screen="portal"]')).toBeVisible();
 await expect(page.getByRole('progressbar')).toHaveCount(0);
 await page.locator('button.portal-connect-button').click();await expect(page).toHaveURL(destination,{timeout:10000});
 expect(connectingVisible).toBe(true);expect(grants).toBe(1);
});

test('server verification shows branded progress without JavaScript',async({browser,baseURL})=>{
 const context=await browser.newContext({javaScriptEnabled:false});const page=await context.newPage();
 await page.route('**/api/connect?**',async route=>{const response=portalConnectionPending(new NextRequest(route.request().url()));return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});});
 await page.goto(baseURL+'/api/connect?portalSessionId=verified-test');
 await expect(page.getByText('Powered by NXBCTQGST')).toBeVisible();await expect(page.getByRole('progressbar')).toBeVisible();
 await context.close();
});

test('an unresponsive captive transport offers retry without forgetting or disabling WiFi',async({page})=>{
 const layout=createPresetDocument('trien-lam');for(const variant of Object.values(layout.variants))for(const node of Object.values(variant.flow))if(node)node.element.enabled=false;
 await page.route('**/api/portal?**',r=>r.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',apMac:'11:22:33:44:55:66',ssid:'Open',unifiSite:'s1',device:'mobile'},campaignId:'c1',portalSessionId:'signed-test'}}}));
 await page.addInitScript(()=>{const original=window.fetch;window.fetch=(...args)=>String(args[0]).includes('/api/connect')?new Promise(()=>{}):original(...args);});
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&apMac=11:22:33:44:55:66&ssid=Open&unifiSite=s1');await expect(page.locator('button.portal-connect-button')).toBeVisible();
 await page.clock.install();await page.locator('button.portal-connect-button').click();await page.clock.runFor(12001);
 await expect(page.getByRole('button',{name:'Thử lại kết nối',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Thử lại kết nối',exact:true}).click();await expect(page.locator('button.portal-connect-button')).toBeEnabled();
});


test('durable admission posts once, polls the same source-bound attempt and redirects only after confirmation',async({page})=>{
 const layout=createPresetDocument('trien-lam');for(const variant of Object.values(layout.variants))for(const node of Object.values(variant.flow))if(node)node.element.enabled=false;
 let admissions=0,polls=0;
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/api/portal')return route.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',unifiSite:'s1'},campaignId:'c1',portalSessionId:'signed-test'}}});
  if(url.pathname==='/api/connect'){admissions++;expect(req.method()).toBe('POST');return route.fulfill({status:202,headers:{'Retry-After':'1'},json:{success:false,code:'PORTAL_GRANT_PENDING',attemptId:'attempt-1',statusUrl:'/api/connect/status?attemptId=attempt-1&mac=aa:bb:cc:dd:ee:ff&ssid=Open&unifiSite=s1',state:'accepted'}});}
  if(url.pathname==='/api/connect/status'){polls++;expect(req.method()).toBe('GET');expect(req.headers()['x-portal-session']).toBe('signed-test');if(polls<2)return route.fulfill({status:202,headers:{'Retry-After':'1'},json:{success:false,code:'PORTAL_GRANT_PENDING',attemptId:'attempt-1',statusUrl:url.pathname+url.search,state:'confirming'}});return route.fulfill({json:{success:true,data:{authorized:true,redirectUrl:destination}}});}
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=Open&unifiSite=s1');await page.locator('button.portal-connect-button').click();await expect(page.locator('[data-inline-connect-progress]')).toBeVisible();await expect(page.locator('[data-inline-connect-progress]')).not.toContainText('93%');await expect(page).toHaveURL(destination,{timeout:15000});expect(admissions).toBe(1);expect(polls).toBe(2);
});
