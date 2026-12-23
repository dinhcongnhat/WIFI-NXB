'use client';
import {useEffect,useState} from 'react';
import {discoveredPortalUrl} from '@/lib/network/portal-discovery';
import {observePortalWake} from '@/lib/portal-wake';
export default function WifiDiscoveryPage(){
 const [retry,setRetry]=useState(0),[error,setError]=useState(false);
 useEffect(()=>observePortalWake(()=>setRetry(n=>n+1),window,window.document),[]);
 useEffect(()=>{
  const query=new URLSearchParams(window.location.search);
  if(['templateId','template_id','template','id','preset','presetId'].some(key=>query.get(key)?.trim())){
   window.location.replace(`/portal${window.location.search}`);
   return;
  }
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;setError(false);
  const pause=()=>new Promise<void>(resolve=>{timer=setTimeout(resolve,1000);});
  void(async()=>{
   for(let attempt=0;attempt<4&&!controller.signal.aborted;attempt++){
    const requestAbort=new AbortController(),cancel=()=>requestAbort.abort();controller.signal.addEventListener('abort',cancel,{once:true});const requestTimer=setTimeout(cancel,8000);
    try{
     const response=await fetch('/api/captive',{cache:'no-store',credentials:'omit',signal:requestAbort.signal});
     if(response.ok){const target=discoveredPortalUrl(await response.json(),window.location.origin);if(target&&!controller.signal.aborted){window.location.replace(target);return;}}
    }catch{if(controller.signal.aborted)return;}finally{clearTimeout(requestTimer);controller.signal.removeEventListener('abort',cancel);}
    if(attempt<3)await pause();
   }
   if(!controller.signal.aborted)setError(true);
  })();return()=>{controller.abort();clearTimeout(timer);};
 },[retry]);
 return <main className="min-h-screen flex items-center justify-center bg-white p-6"><div className="max-w-sm text-center">
  {error?<><h1 className="text-xl font-semibold">Chưa nhận diện được kết nối WiFi</h1><p className="mt-3 text-slate-600">Giữ kết nối WiFi này rồi thử lại để mở trang xác thực.</p><button className="mt-6 rounded-lg bg-blue-600 px-6 py-3 text-white" onClick={()=>setRetry(n=>n+1)}>Mở lại trang WiFi</button></>:<p role="status" className="text-slate-600">Đang mở trang WiFi…</p>}
 </div></main>;
}
