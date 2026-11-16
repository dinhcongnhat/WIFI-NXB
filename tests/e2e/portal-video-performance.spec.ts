import {test,expect,type Page} from '@playwright/test';
import {createDocument,createNode,createSection,DEVICE_KEYS} from '../../src/lib/template-document';
test.beforeEach(async({page})=>{await page.clock.install();});
const source='/api/media/videos/2026/11/10/98be62b0-ba93-4a4a-b426-f80be707b96a-gemini-generated-video-2bb4abc9.mp4';
function layout(){
 const doc=createDocument();
 for(const device of DEVICE_KEYS){
  const v=doc.variants[device];for(const g of Object.values(v.flow))if(g)g.element.enabled=false;
  const section=createSection(v.viewport,'freeform');section.height=device==='desktop'?1605:1116;
  const video=createNode('video');Object.assign(video.element,{src:source,aspectRatio:'auto',muted:true,autoplay:true,controls:false});
  const button=createNode('connect_button');Object.assign(button.element,{text:'Kết nối Internet',countdownEnabled:true,countdownSeconds:5});
  video.layout={x:device==='desktop'?535:19,y:118,width:344,height:618,rotation:0};
  button.layout={x:device==='desktop'?518:22,y:750,width:342,height:67,rotation:0};
  section.nodes=[video,button];v.sections=[section];
 }
 return doc;
}
async function fixture(page:Page,ready=true){
 let admissions=0,handoffs=0;const state={ready,reset:false};
 await page.route('**/api/**',route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.pathname==='/api/portal')return route.fulfill({json:{success:true,data:{layout:layout(),params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'NXBST-2026',unifiSite:'s1',device:u.searchParams.get('device')||'mobile'},portalSessionId:'signed-video'}}});
  if(u.pathname==='/api/connect'){
   admissions++;
   if(!state.ready)return route.fulfill({status:202,headers:{'X-Portal-Poll-After-Ms':'250'},json:{code:'PORTAL_GRANT_PENDING',state:'confirming',statusUrl:'/api/connect/status?attemptId=video-test'}});
   return route.fulfill({headers:{'X-Portal-Status-Url':'/api/connect/status?attemptId=video-test'},json:{success:true,data:{authorized:true,redirectUrl:'http://127.0.0.1:3102/video-destination'}}});
  }
  if(u.pathname==='/api/connect/status'){
   if(r.isNavigationRequest()){handoffs++;return route.fulfill({status:state.reset?403:200,contentType:'text/html; charset=utf-8',body:state.reset?'<h1>Phiên đã Reset</h1>':'<h1>Internet đã xác nhận</h1>'});}
   return route.fulfill({status:state.ready?200:202,headers:{'X-Portal-Poll-After-Ms':'250'},json:state.ready?{success:true,data:{authorized:true,redirectUrl:'http://127.0.0.1:3102/video-destination'}}:{code:'PORTAL_GRANT_PENDING',state:'confirming',statusUrl:'/api/connect/status?attemptId=video-test'}});
  }
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=NXBST-2026&unifiSite=s1');
 await expect(page.locator('button.portal-connect-button')).toBeVisible();
 return {state,get admissions(){return admissions;},get handoffs(){return handoffs;}};
}
test('published auto video stays inside its frame and deleted canvas tail is absent on phone, tablet and desktop',async({page})=>{
 for(const width of [320,393,820,1920]){
  await page.setViewportSize({width,height:844});await fixture(page);
  const video=page.locator('.portal-page video'),button=page.locator('button.portal-connect-button');
  await expect(video).toHaveAttribute('src','/portal-video/nxb-introduction-v1.mp4');
  await expect(video).toHaveAttribute('poster','/portal-video/nxb-introduction-v1.webp');
  const vb=await video.boundingBox(),bb=await button.boundingBox();
  expect(vb!.y+vb!.height).toBeLessThanOrEqual(bb!.y+2);
  const bounds=await page.locator('.portal-page').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,height:el.getBoundingClientRect().height}));
  expect(bounds.scroll).toBeLessThanOrEqual(bounds.width+1);
  expect(bounds.height).toBeLessThan(1000);
 }
});
test('ready countdown click uses one read-only handoff despite a stalled video and never grants twice',async({page})=>{
 await page.route('**/portal-video/*.mp4',route=>route.abort('timedout'));
 const f=await fixture(page);await expect.poll(()=>f.admissions).toBe(1);await page.clock.runFor(5000);
 await page.locator('button.portal-connect-button').click();
 await expect(page.getByRole('heading',{name:'Internet đã xác nhận'})).toBeVisible();
 expect(f.admissions).toBe(1);expect(f.handoffs).toBe(1);
});
test('pending authorization keeps the advertisement source and never redirects before confirmation',async({page})=>{
 const f=await fixture(page,false);await expect.poll(()=>f.admissions).toBe(1);await page.clock.runFor(5000);
 await page.locator('button.portal-connect-button').click();
 const progress=page.getByRole('progressbar',{name:'Tiến trình kết nối WiFi'});
 await expect(progress).toHaveAttribute('aria-valuenow',/^(9[0-8]|88|89)$/);
 await expect(page.locator('.portal-page video')).toHaveAttribute('src','/portal-video/nxb-introduction-v1.mp4');
 await page.clock.runFor(1500);await expect(progress).toHaveAttribute('aria-valuenow','98');
 expect(f.admissions).toBe(1);expect(f.handoffs).toBe(0);expect(page.url()).toContain('/portal?');
});
test('ready handoff still rejects a Reset that occurs during the countdown',async({page})=>{
 const f=await fixture(page);await expect.poll(()=>f.admissions).toBe(1);await page.clock.runFor(5000);f.state.reset=true;
 await page.locator('button.portal-connect-button').click();await expect(page.getByRole('heading',{name:'Phiên đã Reset'})).toBeVisible();expect(f.admissions).toBe(1);
});

test('a slow destination keeps video visible and reports Internet ready instead of waiting at 99 percent',async({page})=>{
 const f=await fixture(page);await expect.poll(()=>f.admissions).toBe(1);await page.clock.runFor(5000);
 let held:any;await page.route('**/api/connect/status*',route=>{if(route.request().isNavigationRequest()){held=route;return;}return route.fallback();});
 await page.locator('button.portal-connect-button').click({noWaitAfter:true});
 const progress=page.getByRole('progressbar',{name:'Tiến trình kết nối WiFi'});
 await expect(progress).toHaveAttribute('aria-valuenow','100');
 await expect(page.locator('.portal-page video')).toHaveAttribute('src','/portal-video/nxb-introduction-v1.mp4');
 await page.clock.runFor(3500);await expect(page.getByRole('link',{name:'Mở trang đích'})).toBeVisible();
 await expect(page.getByText('Internet đã sẵn sàng. Trang đích đang phản hồi chậm.')).toBeVisible();
 if(held)await held.fulfill({contentType:'text/html',body:'<h1>Trang đích</h1>'});
});
