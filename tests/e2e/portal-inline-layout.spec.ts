import {test,expect} from '@playwright/test';
import {createDocument,createNode,createSection} from '../../src/lib/template-document';

// A narrow, fixed-position CMS button near its footer must not grow when connecting.
function portalData(){
 const layout=createDocument();
 for(const variant of Object.values(layout.variants)){
  for(const gate of Object.values(variant.flow))if(gate)gate.element.enabled=false;
  variant.background={...variant.background,color:'#fff',pagePadding:'12px'};
  variant.backgroundMedia={};
  const section=createSection({width:366,height:540},'freeform');
  Object.assign(section,{background:'#8c302e',borderRadius:'24px'});
  const title=createNode('title');title.id='layout-title';Object.assign(title.element,{content:'WIFI PHÒNG HỌP',color:'#fff',fontSize:'24px'});
  Object.assign(title.layout,{x:24,y:24,width:318,height:64});
  const button=createNode('connect_button');button.id='layout-connect';
  Object.assign(button.element,{text:'Kết nối WiFi',bgColor:'#fff',color:'#8c302e',buttonWidth:'180px',termsText:'',fontSize:'16px',paddingY:'12px'});
  Object.assign(button.layout,{x:83,y:410,width:200,height:64});
  const footer=createNode('description');footer.id='layout-footer';
  Object.assign(footer.element,{content:'Nhà xuất bản Chính trị quốc gia Sự thật',color:'#fff',fontSize:'12px'});
  Object.assign(footer.layout,{x:24,y:490,width:318,height:30});
  section.nodes=[title,button,footer];variant.sections=[section];
 }
 return {success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'WIFI PHÒNG HỌP',unifiSite:'s1'},portalSessionId:'signed-test'}};
}

for(const width of [320,390])test(`connecting stays inside the CMS button and above its footer at ${width}px`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:568});
 let release!:()=>void;const held=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/**',async route=>{
  if(new URL(route.request().url()).pathname==='/api/portal')return route.fulfill({json:portalData()});
  await held;return route.fulfill({status:202,json:{success:false,code:'UNIFI_AUTHORIZATION_PENDING'}});
 });
 try{
  await page.goto('/portal?ssid=Meeting&unifiSite=s1');
  const button=page.locator('.portal-connect-button');await expect(button).toBeVisible();
  const before=(await button.boundingBox())!;
  await page.clock.install();
  await button.click();
  const progress=page.locator('[data-inline-connect-progress]');await expect(progress).toBeVisible();
  await page.clock.fastForward(12000);
  await page.screenshot({path:testInfo.outputPath('connecting.png'),fullPage:true});
  const after=(await progress.boundingBox())!;
  const footer=(await page.locator('[data-node-id="layout-footer"]').boundingBox())!;
  const section=(await page.locator('[data-design-section]').boundingBox())!;
  expect(after.x).toBeGreaterThanOrEqual(before.x-1);
  expect(after.x+after.width).toBeLessThanOrEqual(before.x+before.width+1);
  expect(after.y+after.height).toBeLessThanOrEqual(before.y+before.height+1);
  expect(after.y+after.height).toBeLessThan(footer.y);
  expect(after.y+after.height).toBeLessThan(section.y+section.height);
  expect(after.x).toBeGreaterThanOrEqual(0);
  expect(after.x+after.width).toBeLessThanOrEqual(width);
  expect(after.y).toBeGreaterThanOrEqual(0);
  expect(after.y+after.height).toBeLessThanOrEqual(568);
  // Authorization has no measurable percentage; the pending status must fit
  // the original footprint without implying that AP confirmation is complete.
  const status=progress.getByRole('status');
  await expect(status).toContainText('Đang');
  expect(await status.evaluate(el=>el.scrollHeight<=parseFloat(getComputedStyle(el).lineHeight)+1)).toBe(true);
  const track=page.getByRole('progressbar',{name:'Tiến trình kết nối WiFi'});
  await expect(track).toHaveAttribute('aria-valuetext',/Đang/);
  const bar=(await track.boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(after.x);
  expect(bar.x+bar.width).toBeLessThanOrEqual(after.x+after.width);
  expect(bar.y+bar.height).toBeLessThanOrEqual(after.y+after.height);
  await expect(page.locator('[data-node-id="layout-title"]')).toContainText('WIFI PHÒNG HỌP');
  await expect(page.locator('[data-node-id="layout-footer"]')).toContainText('Nhà xuất bản Chính trị quốc gia Sự thật');
  expect(new URL(page.url()).pathname).toBe('/portal');
 }finally{release();await page.goto('about:blank');}
});
