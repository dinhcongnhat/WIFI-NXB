import {expect,test} from '@playwright/test';
import {createPresetDocument,TEMPLATE_PRESETS} from '../../src/lib/template-presets';
import {MOCK_ATTENDANCE_SESSION} from '../../src/components/renderer/flow-runtime';
for(const preset of TEMPLATE_PRESETS){
 test(`${preset.name} offers guest continuation without an attendance submission`,async({page})=>{
  const layout=createPresetDocument(preset.id);
  for(const variant of Object.values(layout.variants))for(const [key,node]of Object.entries(variant.flow))if(node)node.element.enabled=key==='attendanceGate'||key==='announcement';
  const mac='aa:bb:cc:dd:ee:ff',apMac='a4:f8:ff:32:b4:b7',ssid='WIFI PHÒNG HỌP',portalSessionId='signed-exact-meeting-session';
  const writes:{path:string;body:any}[]=[];
  await page.route('**/api/**',async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==='/api/portal')return route.fulfill({json:{success:true,data:{layout,params:{mac,apMac,ssid,unifiSite:'default',device:'mobile'},portalSessionId,attendanceSession:{...MOCK_ATTENDANCE_SESSION,ssid,targetApMacs:[apMac]},isAlreadyRegistered:false}}});
   if(request.method()!=='GET')writes.push({path,body:request.postDataJSON()});
   if(path==='/api/attendance/portal/skip')return route.fulfill({json:{success:true}});
   return route.fulfill({status:400,json:{success:false,error:'Unexpected mutation'}});
  });
  await page.goto('/portal?'+new URLSearchParams({mac,apMac,ssid,unifiSite:'default'}));
  await expect(page.locator('[data-screen="attendance_gate"]')).toBeVisible();
  await page.getByRole('button',{name:'Tiếp tục với tư cách khách mời',exact:true}).click();
  await expect(page.locator('[data-screen="portal"]')).toBeVisible();
  await expect(page.locator('[data-screen="announcement"]')).toHaveCount(0);
  expect(writes).toEqual([{path:'/api/attendance/portal/skip',body:{portalSessionId,sessionId:MOCK_ATTENDANCE_SESSION.id,ssid,apMac,mac}}]);
  await expect(page.locator('button.portal-connect-button')).toBeVisible();
 });
}
