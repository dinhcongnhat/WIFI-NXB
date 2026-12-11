import {test,expect} from '@playwright/test';
for(const status of ['ready','pending'])test(`campaign creation reports ${status} portal synchronization after choosing Mẫu 2`,async({page})=>{
 let saved:any;
 await page.addInitScript(()=>localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`));
 await page.route('**/api/**',async route=>{
  const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/api/auth/me')return route.fulfill({json:{success:true,data:{id:'admin',username:'admin',role:'SUPERADMIN'}}});
  if(path==='/api/campaigns'&&r.method()==='POST'){saved=r.postDataJSON();return route.fulfill({status:201,json:{success:true,data:{id:'c1',...saved},portalSync:status}});}
  const data=path==='/api/templates'?[{id:'t2',name:'Mẫu 2',status:'published'}]:path==='/api/unifi/ssids'?[{_id:'w1',name:'MARKETING',enabled:true,security:'open',isGuest:true}]:[];
  return route.fulfill({json:{success:true,data,site:'default'}});
 });
 await page.goto('/admin/campaigns/new');await page.getByPlaceholder('VD: Hội nghị Khoa học Quý III').fill('TEST');await page.getByRole('combobox').first().selectOption('t2');
 await page.locator('input[type="datetime-local"]').nth(0).fill('2026-11-02T08:00');await page.locator('input[type="datetime-local"]').nth(1).fill('2026-11-11T08:00');await page.getByRole('button',{name:'Lưu chiến dịch',exact:true}).click();
 await expect.poll(()=>saved?.templateId).toBe('t2');expect(saved).toMatchObject({ssid:'MARKETING',unifiSite:'default',wlanConfId:'w1'});
 await expect(page.getByText(status==='ready'?'Tạo chiến dịch thành công':'Đã lưu chiến dịch nhưng portal chưa sẵn sàng. Vui lòng kiểm tra đồng bộ UniFi.',{exact:true})).toBeVisible();
});

test('editing a campaign warns when portal configuration has not synchronized',async({page})=>{
 let saved:any;const campaign={id:'c1',name:'TEST',ssid:'MARKETING',unifiSite:'default',wlanConfId:'w1',templateId:'t2',startTime:'2026-11-02T08:00:00Z',endTime:'2026-11-11T08:00:00Z',active:true,portalEnabled:true};
 await page.addInitScript(()=>localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`));
 await page.route('**/api/**',route=>{
  const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/api/auth/me')return route.fulfill({json:{success:true,data:{id:'admin',username:'admin',role:'SUPERADMIN'}}});
  if(path==='/api/campaigns/c1'&&r.method()==='PUT'){saved=r.postDataJSON();return route.fulfill({json:{success:true,data:{...campaign,...saved},portalSync:'pending'}});}
  const data=path==='/api/campaigns/c1'?campaign:path==='/api/templates'?[{id:'t2',name:'Mẫu 2',status:'published'}]:path==='/api/unifi/ssids'?[{_id:'w1',name:'MARKETING',enabled:true,security:'open',isGuest:true}]:[];
  return route.fulfill({json:{success:true,data,site:'default'}});
 });
 await page.goto('/admin/campaigns/c1');await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();await expect.poll(()=>saved?.templateId).toBe('t2');await expect(page.getByText('Đã lưu chiến dịch nhưng portal chưa sẵn sàng. Vui lòng kiểm tra đồng bộ UniFi.',{exact:true})).toBeVisible();
});
