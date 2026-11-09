import {test,expect} from '@playwright/test';
import {createPresetDocument} from '../../src/lib/template-presets';
test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
async function portal(page:any,videoUrl='/nxb-templates/video-nxb-portrait.mp4'){
 const layout=createPresetDocument('xuat-ban-so');for(const v of Object.values(layout.variants)){const video=v.flow.videoGate!.element;if(video.type==='video_gate'){video.enabled=true;video.videoUrl=videoUrl;video.muted=true;video.skipAfter=2;}}
 let grants=0;await page.route('**/api/**',(r:any)=>{if(new URL(r.request().url()).pathname==='/api/portal')return r.fulfill({json:{success:true,data:{layout,params:{mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',device:'mobile',unifiSite:'s1'},portalSessionId:'signed-test'}}});grants++;return r.fulfill({json:{success:true}});});
 await page.goto('/portal?ssid=Open&unifiSite=s1');await expect(page.locator('[data-screen="video_gate"]')).toBeVisible();return()=>grants;
}
test('a mobile tap enables audio and plays the real video without granting Internet',async({page})=>{
 const grants=await portal(page);const video=page.locator('video');
 await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.readyState)).toBeGreaterThanOrEqual(2);
 await page.getByRole('button',{name:/Bật âm thanh video|Chạm để phát video có tiếng/}).tap();
 await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>!v.muted&&!v.paused&&v.volume===1)).toBe(true);
 await expect(page.getByRole('progressbar',{name:'Tiến trình xem video'})).toBeVisible();
 const audibleStart=await video.evaluate((v:HTMLVideoElement)=>v.currentTime);
 await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(audibleStart+0.6);
 await page.getByRole('button',{name:'Tắt âm thanh video'}).tap();await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.muted)).toBe(true);expect(grants()).toBe(0);
});
test('a rejected autoplay request still offers an explicit sound gesture and recovers on a tap',async({page})=>{
 await page.addInitScript(()=>{const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(!(window as any).autoplayWasRejected){(window as any).autoplayWasRejected=true;this.autoplay=false;this.pause();return Promise.reject(new DOMException('Gesture required','NotAllowedError'));}(window as any).audioTapWasActive=navigator.userActivation.isActive;return play.call(this);};});
 await portal(page);await page.getByRole('button',{name:/Bật âm thanh video|Chạm để phát video có tiếng/}).tap();
 await expect.poll(()=>page.locator('video').evaluate((v:HTMLVideoElement)=>!v.muted&&!v.paused)).toBe(true);
 expect(await page.evaluate(()=>(window as any).audioTapWasActive)).toBe(true);
 expect(await page.evaluate(()=>(window as any).autoplayWasRejected)).toBe(true);
});
test('a failed video shows an actionable message instead of silently appearing to play',async({page})=>{
 await page.route('**/missing-video.mp4',r=>r.fulfill({status:404,body:''}));await portal(page,'/missing-video.mp4');
 await expect(page.locator('[data-flow-content] [role="alert"]')).toContainText('Không tải được video');await expect(page.getByRole('button',{name:'Chạm để phát video có tiếng'})).toBeVisible();
});
