import {test,expect} from '@playwright/test';
import {createPresetDocument} from '../../src/lib/template-presets';
function data(){const layout=createPresetDocument('trien-lam');for(const v of Object.values(layout.variants))for(const f of Object.values(v.flow))if(f)f.element.enabled=false;return{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',unifiSite:'s1',device:'mobile'},portalSessionId:'signed-test'}};}
test('pending grants keep the same portal and advance inline percent quickly without navigating to connect',async({page})=>{
 let calls=0,finish!:()=>void;const hold=new Promise<void>(resolve=>{finish=resolve;});
 await page.route('**/api/**',async r=>{const path=new URL(r.request().url()).pathname;if(path==='/api/portal')return r.fulfill({json:data()});if(path==='/api/connect'){calls++;await hold;return r.fulfill({status:202,headers:{'Retry-After':'1'},json:{success:false,code:'UNIFI_AUTHORIZATION_PENDING'}});}return r.fulfill({json:{success:true}});});
 await page.goto('/portal?ssid=Open&unifiSite=s1');await expect(page.locator('[data-screen="portal"]')).toBeVisible();
 await page.locator('.portal-connect-button').click();await expect(page.locator('[data-inline-connect-progress]')).toBeVisible();await expect(page.locator('[data-screen="portal"]')).toBeVisible();
 expect(new URL(page.url()).pathname).toBe('/portal');await page.waitForTimeout(1500);
 expect(Number(await page.getByRole('progressbar',{name:'Tiến trình kết nối WiFi'}).getAttribute('aria-valuenow'))).toBeGreaterThan(55);expect(calls).toBe(1);
 finish();await page.goto('about:blank');
});
test('a rejected connection shows retry on the same portal and never claims success',async({page})=>{
 await page.route('**/api/**',r=>new URL(r.request().url()).pathname==='/api/portal'?r.fulfill({json:data()}):r.fulfill({status:403,json:{success:false,error:'Phiên WiFi đã Reset.',portalUrl:'/portal?ssid=Open&unifiSite=s1'}}));
 await page.goto('/portal?ssid=Open&unifiSite=s1');await page.locator('.portal-connect-button').click();
 await expect(page.locator('p[role="alert"]')).toContainText('Phiên WiFi đã Reset.');await expect(page.locator('.portal-connect-button')).toBeEnabled();await expect(page.getByRole('link',{name:'Mở lại trang WiFi'})).toBeVisible();expect(new URL(page.url()).pathname).toBe('/portal');
});
