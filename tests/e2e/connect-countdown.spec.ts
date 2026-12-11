import {test,expect,type Page} from '@playwright/test';
import {createPresetDocument} from '../../src/lib/template-presets';
import {clone,createDocument,createNode} from '../../src/lib/template-document';
import {createServer,type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
let destination:string,website:Server;
test.beforeAll(async()=>{
 website=createServer((_request,response)=>{response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});response.end('<h1>Trang đích</h1>');});
 await new Promise<void>(resolve=>website.listen(0,'127.0.0.1',resolve));destination=`http://127.0.0.1:${(website.address() as AddressInfo).port}/countdown-destination`;
});
test.afterAll(async()=>{website.closeAllConnections();await new Promise<void>((resolve,reject)=>website.close(error=>error?reject(error):resolve()));});

async function portalFixture(page:Page,options:{enabled?:boolean;seconds?:number;duplicate?:boolean;phone?:boolean;confirm?:boolean;delayed?:boolean}={}){
 const layout=createPresetDocument('trien-lam');
 for(const variant of Object.values(layout.variants)){
  for(const gate of Object.values(variant.flow))if(gate)gate.element.enabled=false;
  const node=createNode('connect_button');Object.assign(node.element,{text:'Kết nối ngay',countdownEnabled:options.enabled!==false,countdownSeconds:options.seconds??5,countdownText:'Bỏ qua quảng cáo sau {seconds}s',showPhone:!!options.phone,requireConfirm:!!options.confirm});
  variant.sections[0].nodes=options.duplicate?[node,{...clone(node),id:node.id+'-second',element:{...clone(node.element),id:node.element.id+'-second'}}]:[node];
 }
 const state={admissions:0,handoffs:0,reset:false,ready:!options.delayed};
 await page.route('**/api/**',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.pathname==='/api/portal')return route.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',unifiSite:'s1'},campaignId:'c1',portalSessionId:'signed-test'}}});
  if(url.pathname==='/api/connect'){
   if(request.method()==='POST')state.admissions++;
   if(options.enabled!==false)return route.fulfill({status:202,headers:{'X-Portal-Poll-After-Ms':'250'},json:{code:'PORTAL_GRANT_PENDING',statusUrl:'/api/connect/status?attemptId=prepared-1',state:'accepted'}});
   return route.fulfill({json:{success:true,data:{authorized:true,redirectUrl:destination}}});
  }
  if(url.pathname==='/api/connect/status'){
   if(request.isNavigationRequest()){
    state.handoffs++;expect(url.searchParams.get('portalSessionId')).toBe('signed-test');
    if(state.reset)return route.fulfill({status:403,contentType:'text/html; charset=utf-8',body:'<h1>Phiên đã Reset</h1>'});
    return route.fulfill({status:302,headers:{Location:destination,'Referrer-Policy':'no-referrer'}});
   }
   if(!state.ready)return route.fulfill({status:202,headers:{'X-Portal-Poll-After-Ms':'250'},json:{code:'PORTAL_GRANT_PENDING',statusUrl:'/api/connect/status?attemptId=prepared-1',state:'confirming'}});
   return route.fulfill({json:{success:true,data:{authorized:true,redirectUrl:destination}}});
  }
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.clock.install({time:new Date('2026-11-10T09:00:00Z')});await page.clock.pauseAt(new Date('2026-11-10T09:00:00Z'));
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=Open&unifiSite=s1');await expect(page.locator('button.portal-connect-button').first()).toBeVisible();
 return state;
}
test('prepares once during the ad, unlocks at five seconds, and navigates on the click without another authorization request',async({page})=>{
 const state=await portalFixture(page,{duplicate:true});const buttons=page.locator('button.portal-connect-button');
 await expect(buttons.first()).toContainText('Bỏ qua quảng cáo sau 5s');await expect(buttons.first()).toBeDisabled();
 await expect.poll(()=>state.admissions).toBe(1);await page.clock.runFor(250);
 await page.clock.runFor(4749);await expect(buttons.first()).toBeDisabled();await page.clock.runFor(1);await expect(buttons.first()).toBeEnabled();await expect(buttons.first()).toContainText('Kết nối ngay');
 await expect(page).toHaveURL(/\/portal\?/);await buttons.last().click();await expect(page).toHaveURL(destination);await expect(page.getByRole('heading',{name:'Trang đích'})).toBeVisible();expect(state.admissions).toBe(1);expect(state.handoffs).toBe(1);
});
test('keeps legacy mode manual when the countdown toggle is off',async({page})=>{
 const state=await portalFixture(page,{enabled:false});const button=page.locator('button.portal-connect-button');await page.clock.runFor(6000);
 expect(state.admissions).toBe(0);await expect(button).toBeEnabled();await button.click();await expect(page).toHaveURL(/\/countdown-destination$/);expect(state.admissions).toBe(1);
});
test('waits for phone and explicit terms agreement before starting the timer or granting in the background',async({page})=>{
 const state=await portalFixture(page,{phone:true,confirm:true});const button=page.locator('button.portal-connect-button');
 await page.clock.runFor(8000);expect(state.admissions).toBe(0);await page.locator('input[type="tel"]').fill('0912345678');await page.clock.runFor(1000);expect(state.admissions).toBe(0);
 await page.locator('input[type="checkbox"]').check();await page.clock.runFor(600);await expect.poll(()=>state.admissions).toBe(1);
 await expect(button).toBeDisabled();await page.clock.runFor(5000);await expect(button).toBeEnabled();await button.click();await expect(page).toHaveURL(/\/countdown-destination$/);
});
test('reuses pending authorization after the timer instead of falsely redirecting or submitting twice',async({page})=>{
 const state=await portalFixture(page,{delayed:true});const button=page.locator('button.portal-connect-button');await expect.poll(()=>state.admissions).toBe(1);
 await page.clock.runFor(5000);await button.click();await expect(page.locator('[data-inline-connect-progress]')).toBeVisible();await expect(page).toHaveURL(/\/portal\?/);expect(state.admissions).toBe(1);
 state.ready=true;await page.clock.runFor(1100);await expect(page).toHaveURL(/\/countdown-destination$/);expect(state.admissions).toBe(1);
});
test('custom long ads prepare near the end and still unlock at the configured time',async({page})=>{
 const state=await portalFixture(page,{seconds:20});const button=page.locator('button.portal-connect-button');
 expect(state.admissions).toBe(0);await page.clock.runFor(9999);expect(state.admissions).toBe(0);await page.clock.runFor(1);await expect.poll(()=>state.admissions).toBe(1);
 await page.clock.runFor(9999);await expect(button).toBeDisabled();await page.clock.runFor(1);await expect(button).toBeEnabled();await button.click();await expect(page).toHaveURL(destination);expect(state.admissions).toBe(1);
});
test('a Reset during the ad is rejected by the final read-only handoff instead of using a cached target',async({page})=>{
 const state=await portalFixture(page);await expect.poll(()=>state.admissions).toBe(1);await page.clock.runFor(5000);state.reset=true;
 await page.locator('button.portal-connect-button').click();await expect(page.getByRole('heading',{name:'Phiên đã Reset'})).toBeVisible();expect(state.admissions).toBe(1);expect(state.handoffs).toBe(1);
});
test('simulation counts down and simulates the click without ever contacting authorization',async({page})=>{
 const doc=createDocument();let connects=0;
 for(const variant of Object.values(doc.variants)){for(const gate of Object.values(variant.flow))if(gate)gate.element.enabled=false;const node=createNode('connect_button');Object.assign(node.element,{countdownEnabled:true,countdownSeconds:5});variant.sections[0].nodes=[node];}
 await page.addInitScript(()=>{localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`);localStorage.setItem('username','audit');});
 await page.route('**/api/**',route=>{const path=new URL(route.request().url()).pathname;
  if(path==='/api/auth/me')return route.fulfill({json:{success:true,data:{id:'audit',username:'audit',role:'SUPERADMIN'}}});
  if(path==='/api/templates/countdown-preview')return route.fulfill({json:{success:true,data:{id:'countdown-preview',name:'Mô phỏng quảng cáo',layoutJson:doc}}});
  if(path.startsWith('/api/connect'))connects++;
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.clock.install({time:new Date('2026-11-10T09:00:00Z')});await page.clock.pauseAt(new Date('2026-11-10T09:00:00Z'));
 await page.goto('/admin/templates/countdown-preview/preview?screen=portal');const frame=page.frameLocator('iframe');const button=frame.locator('button.portal-connect-button');await expect(button).toBeDisabled();await page.clock.runFor(5000);await expect(button).toBeEnabled();await button.click();await expect(frame.getByText('Đã kết nối thành công (mô phỏng).',{exact:true})).toBeVisible();expect(connects).toBe(0);
});
test('CMS saves editable countdown settings and edit mode never authorizes a visitor',async({page})=>{
 const doc=createDocument();let saved=doc,connects=0;
 for(const variant of Object.values(doc.variants)){const node=createNode('connect_button');variant.sections[0].nodes=[node];}
 await page.addInitScript(()=>{localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`);localStorage.setItem('username','audit');});
 await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(path==='/api/auth/me')return route.fulfill({json:{success:true,data:{id:'audit',username:'audit',role:'SUPERADMIN'}}});
  if(path==='/api/templates/countdown-editor'){
   if(req.method()==='PUT')saved=req.postDataJSON().layoutJson;
   return route.fulfill({json:{success:true,data:{id:'countdown-editor',name:'Đếm ngược quảng cáo',status:'draft',draftVersion:1,layoutJson:saved,campaigns:[]}}});
  }
  if(path==='/api/connect')connects++;
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto('/admin/templates/countdown-editor/builder?screen=portal');const canvas=page.frameLocator('iframe[title="Canvas thiết kế"]');await canvas.locator('[data-node-id]').first().click();
 await page.getByLabel('Bật chế độ đếm ngược xem quảng cáo').check();await expect(page.getByLabel('Thời gian chờ (giây)')).toHaveValue('5');
 await page.getByLabel('Thời gian chờ (giây)').fill('8');await page.getByLabel('Chữ khi đang đếm ngược').fill('Xem ưu đãi trong {seconds}s');
 await expect(canvas.locator('button.portal-connect-button')).toContainText('Xem ưu đãi trong 8s');
 await expect.poll(()=>JSON.stringify(saved)).toContain('"countdownSeconds":8');expect(connects).toBe(0);
 await page.screenshot({path:'.tmp/countdown-cms.png',fullPage:true});
 await page.reload();await canvas.locator('[data-node-id]').first().click();await expect(page.getByLabel('Thời gian chờ (giây)')).toHaveValue('8');await expect(page.getByLabel('Chữ khi đang đếm ngược')).toHaveValue('Xem ưu đãi trong {seconds}s');
});
