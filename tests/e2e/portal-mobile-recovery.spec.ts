import {test,expect} from '@playwright/test';
import {createPresetDocument} from '../../src/lib/template-presets';
import {MOCK_ATTENDANCE_SESSION} from '../../src/components/renderer/flow-runtime';

test.use({viewport:{width:390,height:844}});
const query='mac=02:11:22:33:44:55&ssid=Guest&apMac=02:aa:bb:cc:dd:ee&unifiSite=default';
const pending={success:false,code:'UNIFI_CLIENT_PENDING',error:'Đang chờ điểm phát WiFi cập nhật kết nối của bạn.'};

test('app switching preserves meeting answers through token refresh and clears them after submit or meeting change',async({page})=>{
 const layout=createPresetDocument('trien-lam');
 for(const variant of Object.values(layout.variants))for(const [key,node]of Object.entries(variant.flow))if(node)node.element.enabled=key==='attendanceGate';
 let token='token-before-wake',meeting='meeting-one',reads=0,removeDepartment=false;const submitted:any[]=[];
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/portal'){reads++;return route.fulfill({json:{success:true,data:{layout,params:{mac:'02:11:22:33:44:55',ssid:'Guest',apMac:'02:aa:bb:cc:dd:ee',unifiSite:'default',device:'mobile'},portalSessionId:token,attendanceSession:{...MOCK_ATTENDANCE_SESSION,id:meeting,formSchema:[{id:'name',type:'text',label:'Họ và tên',required:true},...(removeDepartment?[]:[{id:'extra',type:'text',label:'Đơn vị',required:false}])]},isAlreadyRegistered:false}}});}
  if(path==='/api/attendance/portal/submit'){submitted.push(route.request().postDataJSON());return route.fulfill({json:{success:true}});}
  return route.fulfill({json:{success:true}});
 });
 await page.goto('/portal?'+query);
 await page.getByRole('textbox',{name:'Họ và tên',exact:true}).fill('Nguyễn Văn An');
 await page.getByRole('textbox',{name:'Đơn vị',exact:true}).fill('Phòng biên tập');
 const wake=()=>page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
 const before=reads;token='token-after-wake';removeDepartment=true;await wake();
 await expect.poll(()=>reads).toBeGreaterThan(before);
 await expect(page.getByRole('textbox',{name:'Họ và tên',exact:true})).toHaveValue('Nguyễn Văn An');
 await page.locator('form button[type="submit"]').click();
 await expect(page.locator('[data-screen="portal"]')).toBeVisible();
 expect(submitted[0]).toMatchObject({portalSessionId:token});
 expect(submitted[0].answers).toEqual({name:'Nguyễn Văn An'});
 await page.waitForTimeout(1100);await wake();
 await expect(page.getByRole('textbox',{name:'Họ và tên',exact:true})).toHaveValue('');
 await page.getByRole('textbox',{name:'Họ và tên',exact:true}).fill('Draft buổi trước');
 meeting='meeting-two';await page.waitForTimeout(1100);await wake();
 await expect(page.getByRole('textbox',{name:'Họ và tên',exact:true})).toHaveValue('');
 await page.getByRole('textbox',{name:'Họ và tên',exact:true}).fill('Draft khách mời');
 await page.getByRole('button',{name:'Tiếp tục với tư cách khách mời',exact:true}).click();
 await expect(page.locator('[data-screen="portal"]')).toBeVisible();
 await page.waitForTimeout(1100);await wake();
 await expect(page.getByRole('textbox',{name:'Họ và tên',exact:true})).toHaveValue('');
});

test('mobile discovery shows AP progress and a safe manual link without granting access',async({page})=>{
 let grants=0;
 await page.route('**/api/**',route=>{
  if(new URL(route.request().url()).pathname==='/api/portal')return route.fulfill({status:409,headers:{'Retry-After':'1'},json:pending});
  grants++;return route.fulfill({json:{success:true}});
 });
 await page.goto('/portal?'+query+'&redirectUrl=https://evil.example');
 await expect(page.getByRole('heading',{name:'Đang xác minh kết nối WiFi'})).toBeVisible();
 await expect(page.getByRole('status')).toContainText(pending.error);
 const link=page.getByRole('link',{name:'Mở lại trang WiFi'});
 await expect(link).toBeVisible();
 expect(await link.getAttribute('href')).toBe('/portal?'+new URLSearchParams(query).toString());
 expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(48);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 expect(grants).toBe(0);
});

test('pending discovery expires visibly and retry restores the mobile Portal without automatic consent',async({page})=>{
 let ready=false,grants=0;
 const layout=createPresetDocument('trien-lam');
 for(const variant of Object.values(layout.variants))for(const node of Object.values(variant.flow))if(node)node.element.enabled=false;
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/portal')return ready
   ?route.fulfill({json:{success:true,data:{layout,params:{mac:'02:11:22:33:44:55',ssid:'Guest',apMac:'02:aa:bb:cc:dd:ee',unifiSite:'default',device:'mobile'},portalSessionId:'signed-test'}}})
   :route.fulfill({status:409,headers:{'Retry-After':'1'},json:pending});
  if(path==='/api/connect')grants++;
  return route.fulfill({json:{success:false,error:'Test destination unavailable'}});
 });
 await page.clock.install();
 await page.goto('/portal?'+query);
 await expect(page.getByRole('status')).toContainText(pending.error);
 await page.clock.fastForward(60001);
 await expect(page.locator('p[role="alert"]')).toContainText('Chưa xác minh được kết nối WiFi');
 const retry=page.getByRole('button',{name:'Thử lại',exact:true});
 expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(48);
 ready=true;await retry.click();
 await expect(page.locator('[data-screen="portal"]')).toBeVisible();expect(grants).toBe(0);
 await page.locator('button.portal-connect-button').click();
 await expect.poll(()=>grants).toBe(1);
});
