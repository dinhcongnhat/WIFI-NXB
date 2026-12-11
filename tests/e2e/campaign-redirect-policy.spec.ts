import {test,expect} from '@playwright/test';
const campaign={id:'redirect-campaign',name:'Redirect test',ssid:'NXBST-2026',templateId:'t1',startTime:'2026-01-01T00:00:00Z',endTime:'2027-01-01T00:00:00Z',active:true,portalEnabled:true,redirectUrl:'https://stbook.vn/',unifiSite:'default'};
async function setup(page:any,policy:any=null){
 const writes:any[]=[];
 await page.addInitScript(()=>localStorage.setItem('token',`test.${btoa(JSON.stringify({exp:4102444800}))}.test`));
 await page.route('**/api/**',(route:any)=>{const req=route.request(),path=new URL(req.url()).pathname;
  if(req.method()==='PUT'){writes.push(req.postDataJSON());return route.fulfill({json:{success:true,data:campaign}});}
  const data=path==='/api/auth/me'?{id:'admin',username:'admin',role:'SUPERADMIN'}:path==='/api/campaigns/redirect-campaign'?{...campaign,redirectPolicy:policy}:path==='/api/templates'?[{id:'t1',name:'Published',status:'published'}]:[];
  return route.fulfill({json:{success:true,data}});
 });
 await page.goto('/admin/campaigns/redirect-campaign');return writes;
}
test('campaign supports three sequential destinations and preserves the legacy fallback',async({page})=>{
 const writes=await setup(page);await page.getByLabel('Cách chọn trang đích').selectOption('rotation');
 await expect(page.getByLabel('Link 1',{exact:true})).toHaveValue('https://stbook.vn/');
 await page.getByRole('button',{name:'Thêm link'}).click();await page.getByLabel('Link 2',{exact:true}).fill('https://example.org/afternoon');
 await page.getByRole('button',{name:'Thêm link'}).click();await page.getByLabel('Link 3',{exact:true}).fill('https://example.net/');
 await expect(page.getByRole('button',{name:'Thêm link'})).toBeDisabled();await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
 expect(writes).toHaveLength(1);expect(writes[0].redirectUrl).toBe('https://stbook.vn/');expect(writes[0].redirectPolicy.mode).toBe('rotation');expect(writes[0].redirectPolicy.targets.map((t:any)=>t.url)).toEqual(['https://stbook.vn/','https://example.org/afternoon','https://example.net/']);
});
test('campaign edits morning and afternoon schedules using Vietnam time',async({page})=>{
 const writes=await setup(page,{version:1,mode:'schedule',targets:[{id:'am',url:'https://stbook.vn/',startTime:'00:00',endTime:'13:00'},{id:'pm',url:'https://example.org/',startTime:'13:00',endTime:'23:59'}]});
 await expect(page.getByLabel('Cách chọn trang đích')).toHaveValue('schedule');await expect(page.getByText(/Giờ Việt Nam/)).toBeVisible();await page.getByLabel('Đến giờ — link 2').fill('22:30');await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
 expect(writes[0].redirectPolicy.targets[0].id).toBe('am');expect(writes[0].redirectPolicy.targets[1]).toMatchObject({id:'pm',endTime:'22:30'});
});
