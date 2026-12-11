import {test,expect,type Page} from '@playwright/test';
import {createPresetDocument} from '../../src/lib/template-presets';
test.setTimeout(90000);
async function fixture(page:Page) {
  let saved=createPresetDocument('hospitality-stay'),version=1,mutations=0;
  await page.addInitScript(()=>{localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`);localStorage.setItem('username','audit');});
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/auth/me')return route.fulfill({json:{success:true,data:{id:'audit',username:'audit',role:'SUPERADMIN'}}});
    const template={id:'edit-test',name:'Bản nháp kiểm thử',status:'draft',updatedAt:'2026-11-11T00:00:00Z',_count:{campaigns:0},layoutJson:saved,draftVersion:version,campaigns:[]};
    if(path==='/api/templates/edit-test'){
      if(route.request().method()==='PUT'){saved=route.request().postDataJSON().layoutJson;version++;}
      return route.fulfill({json:{success:true,data:{...template,layoutJson:saved,draftVersion:version}}});
    }
    if(path==='/api/templates')return route.fulfill({json:{success:true,data:[template]}});
    if(path.startsWith('/api/connect')||path.startsWith('/api/video-'))mutations++;
    return route.fulfill({json:{success:true,data:[]}});
  });
  return {get saved(){return saved;},get mutations(){return mutations;}};
}
test('simple CMS provides the same crop tool and cancel leaves the draft intact',async({page})=>{
  const state=await fixture(page);await page.goto('/admin/templates/edit-test/builder?editor=legacy');
  const imageId=state.saved.variants.mobile.sections[0].nodes.find(n=>n.element.type==='image')!.id;
  await page.frameLocator('iframe[title="Canvas thiết kế"]').locator(`[data-editor-overlay="${imageId}"]`).click();
  await page.getByRole('button',{name:'Cắt & căn khung',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Cắt & căn khung ảnh'});await expect(dialog).toBeVisible();
  const before=JSON.stringify(state.saved);
  await dialog.getByLabel('Vị trí cắt ngang',{exact:true}).fill('33');
  await dialog.getByRole('button',{name:'Hủy',exact:true}).click();
  expect(JSON.stringify(state.saved)).toBe(before);
  await page.getByRole('button',{name:'Cắt & căn khung',exact:true}).click();
  await dialog.getByLabel('Vị trí cắt ngang',{exact:true}).fill('33');
  await dialog.getByRole('button',{name:'Áp dụng khung cắt'}).click();
  await expect.poll(()=>JSON.stringify(state.saved)).toContain('"posX":33');
  expect(state.mutations).toBe(0);
});

