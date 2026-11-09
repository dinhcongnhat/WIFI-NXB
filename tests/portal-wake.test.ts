import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {observePortalWake} from '@/lib/portal-wake';
let win:EventTarget,doc:EventTarget&{visibilityState:string};
beforeEach(()=>{vi.useFakeTimers();win=new EventTarget();doc=Object.assign(new EventTarget(),{visibilityState:'visible'});});
afterEach(()=>vi.useRealTimers());
it('rechecks a page resumed after sleep without depending on DHCP renewal or a new page load',()=>{
 const restart=vi.fn(),cleanup=observePortalWake(restart,win,doc);
 doc.dispatchEvent(new Event('visibilitychange'));expect(restart).not.toHaveBeenCalled();
 doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));vi.advanceTimersByTime(60000);doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));expect(restart).toHaveBeenCalledTimes(1);cleanup();
});
it('coalesces online and restored-page wake events and removes all listeners on cleanup',()=>{
 const restart=vi.fn(),cleanup=observePortalWake(restart,win,doc);win.dispatchEvent(new Event('online'));const restored=Object.assign(new Event('pageshow'),{persisted:true});win.dispatchEvent(restored);expect(restart).toHaveBeenCalledTimes(1);
 vi.advanceTimersByTime(1500);win.dispatchEvent(restored);expect(restart).toHaveBeenCalledTimes(2);cleanup();vi.advanceTimersByTime(1500);win.dispatchEvent(new Event('online'));expect(restart).toHaveBeenCalledTimes(2);
});
it('does not reload on the initial pageshow or while the phone remains hidden',()=>{
 const restart=vi.fn(),cleanup=observePortalWake(restart,win,doc);win.dispatchEvent(new Event('pageshow'));doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));win.dispatchEvent(new Event('online'));expect(restart).not.toHaveBeenCalled();cleanup();
});
