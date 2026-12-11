import {test,expect,type Page} from '@playwright/test';
import {createDocument} from '../../src/lib/template-document';
test.setTimeout(90000);
async function setup(page:Page,screen:'video_gate'|'attendance_gate'|'announcement'){
 let saved=createDocument(),version=1,grants=0;
 for(const v of Object.values(saved.variants)){v.flow.videoGate!.element.enabled=true;v.flow.attendanceGate!.element.enabled=true;v.flow.announcement!.element.enabled=true;Object.assign(v.flow.videoGate!.element,{videoUrl:'/portal-video/nxb-introduction-v1.mp4',dialogMessage:'Vui lòng xem video quảng cáo để kết nối WiFi.'});}
 await page.addInitScript(()=>localStorage.setItem('token',`audit.${btoa(JSON.stringify({exp:4102444800}))}.audit`));
 await page.route('**/api/**',route=>{const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/api/auth/me')return route.fulfill({json:{success:true,data:{id:'audit',username:'audit',role:'SUPERADMIN'}}});
  if(path==='/api/templates/cms-test'){if(r.method()==='PUT'){saved=r.postDataJSON().layoutJson;version++;}return route.fulfill({json:{success:true,data:{id:'cms-test',name:'CMS kiểm thử',status:'draft',layoutJson:saved,draftVersion:version,campaigns:[]}}});}
  if(path==='/api/templates')return route.fulfill({json:{success:true,data:[{id:'cms-test',name:'CMS kiểm thử',status:'draft',layoutJson:saved,updatedAt:'2026-11-12T00:00:00Z',_count:{campaigns:0}}]}});
  if(path.startsWith('/api/connect')||path.startsWith('/api/video-'))grants++;
  return route.fulfill({json:{success:true,data:[]}});
 });
 await page.goto(`/admin/templates/cms-test/builder?editor=puck&screen=${screen}`);await expect(page.locator('.cms-topbar')).toBeVisible();
 const frame=page.frameLocator('iframe[title="Canvas thiết kế"]');await frame.locator('[data-editor-overlay]').first().click();
 return {frame,get saved(){return saved;},get grants(){return grants;}};
}
async function selectText(locator:any,length=3){await locator.evaluate((el:HTMLElement,n:number)=>{const doc=el.ownerDocument,walker=doc.createTreeWalker(el,NodeFilter.SHOW_TEXT),text=walker.nextNode();if(!text)throw Error('Missing editor text');const range=doc.createRange();range.setStart(text,0);range.setEnd(text,Math.min(n,text.textContent!.length));const selection=doc.getSelection()!;selection.removeAllRanges();selection.addRange(range);},length);}
for(const screen of ['video_gate','attendance_gate','announcement'] as const){
 test(`${screen}: selected text formats, persists and reloads from the one CMS`,async({page})=>{
  const f=await setup(page,screen),field=screen==='announcement'?'message':'dialogMessage';
  await expect(page.getByText('Puck Studio',{exact:false})).toHaveCount(0);
  await expect(page.locator('[data-color-popover]')).toHaveCount(0);
  const input=page.locator(`.cms-rich-field [data-rich-field="${field}"] [role="textbox"]`);await input.click();await selectText(input);await page.keyboard.press('Control+b');
  await page.getByRole('button',{name:'Hoàn tất sửa chữ',exact:true}).click();
  const gate=()=>screen==='video_gate'?f.saved.variants.mobile.flow.videoGate!:screen==='attendance_gate'?f.saved.variants.mobile.flow.attendanceGate!:f.saved.variants.mobile.flow.announcement!;
  await expect.poll(()=>(gate().element as import('../../src/types').BaseElement).textFormatting?.[field]?.runs.some(r=>r.bold)).toBe(true);
  await page.reload();await expect(page.locator('.cms-topbar')).toBeVisible();
  const canvas=f.frame.locator(`[data-rich-field="${field}"] [role="textbox"]`);await f.frame.locator('[data-editor-overlay]').first().click();await canvas.dblclick();await selectText(canvas);await page.keyboard.press('Control+i');await f.frame.getByRole('button',{name:'Hoàn tất sửa chữ',exact:true}).click();
  await expect.poll(()=>(gate().element as import('../../src/types').BaseElement).textFormatting?.[field]?.runs.some(r=>r.italic&&r.bold)).toBe(true);
  expect(f.grants).toBe(0);
 });
}
test('inspector separates content, design and settings and opens colors only on click',async({page})=>{
 const f=await setup(page,'video_gate');await expect(page.locator('[data-gate-inspector-section="typography"]')).toBeHidden();await expect(page.locator('[data-gate-inspector-section="content"]')).toBeVisible();
 await page.getByRole('tab',{name:'Thiết kế',exact:true}).click();await expect(page.locator('[data-gate-inspector-section="typography"]')).toBeVisible();await expect(page.locator('[data-gate-inspector-section="content"]')).toBeHidden();await expect(page.locator('[data-color-popover]')).toHaveCount(0);
 await page.getByRole('button',{name:/^Chọn Màu chữ/}).first().click();await expect(page.locator('[data-color-popover]')).toBeVisible();await page.screenshot({path:'outputs/cms-color-on-demand-2026-11-12.png',fullPage:true});await page.keyboard.press('Escape');await expect(page.locator('[data-color-popover]')).toHaveCount(0);
 await page.getByRole('tab',{name:'Thiết lập',exact:true}).click();await expect(page.locator('[data-gate-inspector-section="behavior"]')).toBeVisible();await expect(f.frame.getByRole('button',{name:'Bật âm thanh video'})).toHaveCount(0);expect(f.grants).toBe(0);
 await page.screenshot({path:'outputs/cms-inspector-settings-2026-11-12.png',fullPage:true});
});
test('pencil opens CMS directly without an editor chooser',async({page})=>{await setup(page,'video_gate');await page.goto('/admin/templates');await page.getByRole('button',{name:'Chỉnh sửa CMS kiểm thử',exact:true}).click();await expect(page).toHaveURL(/\/cms-test\/builder$/);await expect(page.locator('.cms-topbar')).toBeVisible();await expect(page.getByRole('dialog',{name:'Chọn trình thiết kế'})).toHaveCount(0);});
test('audible gate autoplay rejection offers playback on the video and a tap retries with sound',async({page})=>{
 await page.route('**/portal-video/*.mp4',route=>route.abort());
 await page.addInitScript(()=>{(window as any).__plays=[];HTMLMediaElement.prototype.play=function(){(window as any).__plays.push({muted:this.muted,volume:this.volume});return navigator.userActivation.isActive?Promise.resolve():Promise.reject(new DOMException('Autoplay blocked','NotAllowedError'));};});
 const doc=createDocument();for(const v of Object.values(doc.variants)){v.flow.videoGate!.element.enabled=true;Object.assign(v.flow.videoGate!.element,{videoUrl:'/portal-video/nxb-introduction-v1.mp4',muted:true});}
 await page.route('**/api/**',route=>{const path=new URL(route.request().url()).pathname;if(path==='/api/portal')return route.fulfill({json:{success:true,data:{layout:doc,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'mock',unifiSite:'mock',device:'mobile'},portalSessionId:'mock'}}});if(path==='/api/video-start')return route.fulfill({json:{success:true,remainingMs:5000}});return route.fulfill({status:403,json:{success:false}});});
 await page.goto('/portal?mac=aa:bb:cc:dd:ee:ff&ssid=mock&unifiSite=mock');const play=page.getByRole('button',{name:'Phát video có âm thanh',exact:true});await expect(play).toBeVisible();await expect(page.getByRole('button',{name:'Bật âm thanh video'})).toHaveCount(0);await play.click();await expect(play).toBeHidden();expect(await page.evaluate(()=>(window as any).__plays.at(-1))).toEqual({muted:false,volume:1});
});

test('toolbar groups never overlap or hide publishing on laptop and desktop',async({page})=>{
 await setup(page,'video_gate');
 for(const width of [1024,1440,1920]){
  await page.setViewportSize({width,height:1000});
  const header=page.locator('.cms-topbar');
  await expect.poll(async()=>header.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  const boxes=await header.locator(':scope > div').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};}));
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];expect(Math.min(a.right,b.right)-Math.max(a.x,b.x)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>1).toBe(false);}
  const publish=page.getByRole('button',{name:'Xuất bản',exact:true});const b=await publish.boundingBox();expect(b!.x).toBeGreaterThanOrEqual(0);expect(b!.x+b!.width).toBeLessThanOrEqual(width+1);
 }
 await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'outputs/cms-toolbar-responsive-2026-11-12.png',fullPage:true});
});
