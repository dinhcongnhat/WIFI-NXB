/** Restart discovery after sleep/network restoration, without granting consent. */
export function observePortalWake(
  restart:()=>void,
  windowTarget:EventTarget,
  documentTarget:EventTarget&{readonly visibilityState:string},
):()=>void {
  let wasHidden=documentTarget.visibilityState==='hidden';
  let lastRestart=-Infinity;
  const refresh=()=>{
    if(documentTarget.visibilityState!=='visible'||Date.now()-lastRestart<1000)return;
    lastRestart=Date.now();restart();
  };
  const visibility=()=>{
    const hidden=documentTarget.visibilityState==='hidden';
    const resumed=wasHidden&&!hidden;wasHidden=hidden;
    if(resumed)refresh();
  };
  const restored=(event:Event)=>{if((event as PageTransitionEvent).persisted)refresh();};
  documentTarget.addEventListener('visibilitychange',visibility);
  windowTarget.addEventListener('online',refresh);
  windowTarget.addEventListener('pageshow',restored);
  return()=>{
    documentTarget.removeEventListener('visibilitychange',visibility);
    windowTarget.removeEventListener('online',refresh);
    windowTarget.removeEventListener('pageshow',restored);
  };
}
