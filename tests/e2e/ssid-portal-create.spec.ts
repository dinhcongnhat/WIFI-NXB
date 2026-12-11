import {test,expect} from '@playwright/test';
async function setup(page:any,status='ready'){
 const writes:any[]=[];let templateReads=0;
 await page.addInitScript(()=>localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`));
 await page.route('**/api/**',(route:any)=>{
  const r=route.request(),p=new URL(r.url()).pathname;if(p==='/api/templates')templateReads++;
  if(p==='/api/unifi/ssids'&&r.method()==='POST'){
   const body=r.postDataJSON();writes.push(body);
   if(status==='no-template')return route.fulfill({status:400,json:{success:false,error:'Chưa có mẫu website đã xuất bản để tạo Portal.',portal:{status:'failed'}}});
   const ready=status==='ready'||writes.length>1;
   return route.fulfill({status:ready?200:409,json:{success:ready,data:{_id:'w1',name:body.name,ssid:body.name,security:'open',enabled:ready,isGuest:ready},portal:{status:ready?'ready':'pending',wlanConfId:'w1',campaignId:'c1',requestId:body.portal?.requestId,message:ready?'Portal đã sẵn sàng.':'Đang chờ controller; SSID vẫn tắt.'}}});
  }
  const data=p==='/api/auth/me'?{id:'admin',username:'admin',role:'SUPERADMIN'}:p==='/api/network/connections'?[{id:'conn',name:'Controller',isDefault:true,config:{site:'default'}}]:p==='/api/unifi/info'?[{name:'default',desc:'Office'}]:p==='/api/templates'?[{id:'published',name:'Mẫu đã xuất bản',publishedRevisionId:'r1',publishedRevision:{id:'r1'}},{id:'draft',name:'Mẫu nháp',status:'draft'}]:[];
  return route.fulfill({json:{success:true,data,site:'default'}});
 });
 await page.goto('/admin/unifi/ssids?connectionId=conn&siteId=default');
 await page.getByRole('button',{name:'Tạo SSID mới',exact:true}).first().click();
 return {writes,templateReads:()=>templateReads};
}
test('creates a managed portal with only the SSID name and checkbox and no template-fetch step',async({page})=>{
 const {writes,templateReads}=await setup(page);const dialog=page.getByRole('dialog',{name:'Tạo SSID mới'});
 await dialog.getByLabel('Tên SSID',{exact:true}).fill('KHÁCH NXB');
 await dialog.getByLabel('Sử dụng Portal của web').check();
 await expect(dialog.getByLabel('Mẫu Portal',{exact:true})).toHaveCount(0);
 await expect(dialog.getByLabel('URL sau khi kết nối')).toHaveCount(0);
 await dialog.getByRole('button',{name:'Tạo SSID',exact:true}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({action:'create',name:'KHÁCH NXB',security:'open',isGuest:false,portal:{enabled:true}});
 expect(writes[0].portal.requestId).toBeTruthy();expect(writes[0].portal.templateId).toBeUndefined();expect(writes[0].portal.redirectUrl).toBeUndefined();expect(templateReads()).toBe(0);
 await expect(page.getByRole('status').filter({hasText:'Portal'})).toBeVisible();await expect(dialog).toHaveCount(0);
});
test('pending configuration retries the same checkbox-only operation without duplicating the SSID',async({page})=>{
 const {writes}=await setup(page,'pending');const dialog=page.getByRole('dialog',{name:'Tạo SSID mới'});
 await dialog.getByLabel('Tên SSID',{exact:true}).fill('KHÁCH NXB');await dialog.getByLabel('Sử dụng Portal của web').check();
 await dialog.getByRole('button',{name:'Tạo SSID',exact:true}).click();
 await expect(dialog.getByText('Đang chờ controller; SSID vẫn tắt.')).toBeVisible();await expect(dialog.getByLabel('Tên SSID',{exact:true})).toBeDisabled();
 await dialog.getByRole('button',{name:'Thử hoàn tất cấu hình',exact:true}).click();await expect.poll(()=>writes.length).toBe(2);expect(writes[1]).toEqual(writes[0]);await expect(dialog).toHaveCount(0);
});
test('the checkbox switches WPA to open automatically and the advanced settings are optional',async({page})=>{
 await setup(page);const dialog=page.getByRole('dialog',{name:'Tạo SSID mới'});
 await dialog.getByLabel('Tên SSID',{exact:true}).fill('KHÁCH NXB');await dialog.getByLabel('Bảo mật',{exact:true}).selectOption('wpa2psk');
 await dialog.getByLabel('Sử dụng Portal của web').check();
 await expect(dialog.getByLabel('Bảo mật',{exact:true})).toHaveValue('open');await expect(dialog.getByLabel('Bảo mật',{exact:true})).toBeDisabled();
 await expect(dialog.getByRole('button',{name:'Tạo SSID',exact:true})).toBeEnabled();await expect(dialog.getByText('Enable VLAN',{exact:true})).not.toBeVisible();
});
test('missing published defaults gives an actionable message without locking or hiding the form',async({page})=>{
 const {writes}=await setup(page,'no-template');const dialog=page.getByRole('dialog',{name:'Tạo SSID mới'});
 await dialog.getByLabel('Tên SSID',{exact:true}).fill('KHÁCH NXB');await dialog.getByLabel('Sử dụng Portal của web').check();await dialog.getByRole('button',{name:'Tạo SSID',exact:true}).click();
 await expect(dialog.getByRole('alert')).toContainText('Chưa có mẫu website đã xuất bản');await expect(dialog.getByLabel('Tên SSID',{exact:true})).toBeEnabled();expect(writes).toHaveLength(1);
});
