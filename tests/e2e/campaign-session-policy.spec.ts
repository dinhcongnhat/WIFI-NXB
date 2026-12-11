import {test,expect} from '@playwright/test';
import { accountIdentity } from './support/accounts';
const campaign={id:'session-campaign',name:'TEST campaign',ssid:'TEST WIFI MARKETING',templateId:'t1',startTime:'2026-01-01T00:00:00Z',endTime:'2027-01-01T00:00:00Z',active:true,portalEnabled:true,template:{id:'t1',name:'Mẫu 4',status:'published'},_count:{logs:1}};
async function setup(page:any,role='SUPERADMIN'){
 const writes:Array<{path:string;method:string;body:any}>=[];
 await page.addInitScript(()=>{localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`);});
 await page.route('**/api/**',(route:any)=>{
  const r=route.request(),path=new URL(r.url()).pathname;
  if(r.method()!=='GET'){writes.push({path,method:r.method(),body:r.postDataJSON()});return route.fulfill({json:{success:true,data:{sessionMinutes:30,queued:2}}});}
  return route.fulfill({json:{success:true,data:path==='/api/auth/me'?{id:'admin',username:'admin',...accountIdentity(role)}:path==='/api/campaigns'?[campaign]:path.endsWith('/session-policy')?{sessionMinutes:240,resetTimes:['00:59','14:00']}:[]}});
 });
 await page.goto('/admin/campaigns');await page.getByRole('button',{name:'Thao tác chiến dịch TEST campaign',exact:true}).click();
 return writes;
}
test('campaign menu saves duration and scopes an explicitly selected reset to this campaign',async({page})=>{
 const writes=await setup(page);await page.getByRole('button',{name:'Thời hạn phiên WiFi',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Thời hạn phiên WiFi'});await expect(dialog).toBeVisible();
 await dialog.getByLabel('Thời hạn phiên (phút)',{exact:true}).fill('30');await dialog.getByRole('button',{name:'Lưu thời hạn',exact:true}).click();await expect(dialog).toHaveCount(0);
 expect(writes).toEqual([{path:'/api/campaigns/session-campaign/session-policy',method:'PUT',body:{sessionMinutes:30,workSessionEnabled:false}}]);
 await page.getByRole('button',{name:'Thao tác chiến dịch TEST campaign',exact:true}).click();await page.getByRole('button',{name:'Thời hạn phiên WiFi',exact:true}).click();
 await dialog.getByRole('button',{name:'1 giờ',exact:true}).click();await dialog.getByLabel('Ngắt các phiên hiện tại để áp dụng ngay').check();await dialog.getByRole('button',{name:'Lưu thời hạn',exact:true}).click();await expect(dialog).toHaveCount(0);
 expect(writes.slice(1)).toEqual([{path:'/api/campaigns/session-campaign/session-policy',method:'PUT',body:{sessionMinutes:60,workSessionEnabled:false}},{path:'/api/campaigns/session-campaign/session-policy',method:'POST',body:{}}]);
});
test('read-only users cannot change the campaign session duration',async({page})=>{await setup(page,'VIEWER');await expect(page.getByRole('button',{name:'Thời hạn phiên WiFi',exact:true})).toBeDisabled();});

test('work-session toggle explains both Vietnam resets, disables relative minutes and saves the mode',async({page})=>{
 const writes=await setup(page);await page.getByRole('button',{name:'Thời hạn phiên WiFi',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Thời hạn phiên WiFi'});const toggle=dialog.getByRole('switch',{name:/Phiên làm việc/});
 await toggle.check();await expect(dialog.getByLabel('Thời hạn phiên (phút)',{exact:true})).toBeDisabled();
 await expect(dialog.getByText(/Reset lúc 00:59 và 14:00 mỗi ngày/)).toBeVisible();
 await dialog.getByRole('button',{name:'Lưu thời hạn',exact:true}).click();
 expect(writes).toEqual([{path:'/api/campaigns/session-campaign/session-policy',method:'PUT',body:{sessionMinutes:240,workSessionEnabled:true}}]);
});
