/** Fetch only our authorization endpoint. The website is navigated to after AP confirmation. */
export class PortalConnectionError extends Error {constructor(message:string,public portalUrl?:string){super(message);}}
export async function connectPortalInline(url:string,signal:AbortSignal,onPending:()=>void):Promise<string>{
 const started=Date.now();let failures=0;
 const origin=window.location.origin,requestUrl=new URL(url,origin),fallback=new URL('/portal',origin);
 for(const key of ['mac','ssid','apMac','unifiSite']){const value=requestUrl.searchParams.get(key);if(value)fallback.searchParams.set(key,value);}
 let portalUrl=fallback.pathname+fallback.search;
 const recovery=(value:unknown)=>{if(typeof value!=='string')return;try{const next=new URL(value,origin);if(next.origin===origin&&next.pathname==='/portal')portalUrl=next.pathname+next.search;}catch{}};
 const pause=(ms:number)=>new Promise<void>((resolve,reject)=>{const cancel=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();});
 while(Date.now()-started<45000&&!signal.aborted){
  const abort=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,cancel=()=>{};
  let response:Response,result:any;
  try{
   // AbortSignal is advisory to the browser transport. Race both headers and
   // response body against a real deadline, including an unresponsive CNA fetch.
   const deadline=new Promise<never>((_,reject)=>{
    cancel=()=>{reject(new DOMException('Aborted','AbortError'));abort.abort();};
    signal.addEventListener('abort',cancel,{once:true});
    timer=setTimeout(()=>{reject(new Error('WiFi request timeout'));abort.abort();},Math.min(8000,45000-(Date.now()-started)));
    if(signal.aborted)cancel();
   });
   [response,result]=await Promise.race([ (async()=>{
    const r=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store',redirect:'error',signal:abort.signal});
    if(r.status>=500||r.status===429)throw Error('temporary');
    return [r,await r.json()] as const;
   })(),deadline]);
   failures=0;
  }catch{
   if(signal.aborted)throw new DOMException('Aborted','AbortError');
   if(++failures>=3)throw new PortalConnectionError('Kết nối đang gián đoạn. Hãy giữ WiFi và bấm Thử lại.',portalUrl);
   onPending();await pause(750);continue;
  }finally{if(timer)clearTimeout(timer);signal.removeEventListener('abort',cancel);}
  recovery(result?.portalUrl);
  if(response.ok&&result?.success===true&&result.data?.authorized===true){
   if(typeof result.data.redirectUrl!=='string'||!result.data.redirectUrl)throw new PortalConnectionError('Chưa có địa chỉ chuyển hướng hợp lệ.',portalUrl);
   const target=new URL(result.data.redirectUrl,origin);
   if(!['http:','https:'].includes(target.protocol)||target.username||target.password)throw new PortalConnectionError('Địa chỉ chuyển hướng chưa hợp lệ.',portalUrl);
   return target.href;
  }
  if(response.status===202&&result?.code==='UNIFI_AUTHORIZATION_PENDING'){
   onPending();await pause(Math.min(2000,Math.max(500,(Number(response.headers.get('Retry-After'))||1)*1000),Math.max(0,45000-(Date.now()-started))));continue;
  }
  throw new PortalConnectionError(typeof result?.error==='string'?result.error:'Phiên WiFi đã thay đổi. Hãy mở lại trang kết nối.',portalUrl);
 }
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 throw new PortalConnectionError('Điểm phát chưa xác nhận Internet. Hãy bấm Thử lại hoặc mở lại trang WiFi.',portalUrl);
}
