/** Fetch only our authorization endpoint. The website is navigated to after AP confirmation. */
export class PortalConnectionError extends Error {constructor(message:string,public portalUrl?:string){super(message);}}
export async function connectPortalInline(url:string,signal:AbortSignal,onPending:(state?:string)=>void,onReady?:(statusUrl:string|null)=>void):Promise<string>{
 const started=Date.now();let failures=0;
 const origin=window.location.origin,requestUrl=new URL(url,origin),fallback=new URL('/portal',origin);
 for(const key of ['mac','ssid','apMac','unifiSite']){const value=requestUrl.searchParams.get(key);if(value)fallback.searchParams.set(key,value);}
 let portalUrl=fallback.pathname+fallback.search;
 let endpoint=url,method=requestUrl.pathname==='/api/connect/status'?'GET':'POST';
 const session=requestUrl.searchParams.get('portalSessionId')||requestUrl.searchParams.get('sessionId')||'';
 // Phone and the signed session travel in the POST body, never in the /api/connect URL (F-183fb264e2).
 const body=method==='POST'&&requestUrl.pathname==='/api/connect'?JSON.stringify(Object.fromEntries(requestUrl.searchParams)):undefined;
 if(body)endpoint=new URL('/api/connect',requestUrl.origin).href;
 const recovery=(value:unknown)=>{if(typeof value!=='string')return;try{const next=new URL(value,origin);if(next.origin===origin&&next.pathname==='/portal')portalUrl=next.pathname+next.search;}catch{}};
 const pause=(ms:number)=>new Promise<void>((resolve,reject)=>{if(Date.now()-started>=45000){resolve();return;}const cancel=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},Math.min(ms,Math.max(0,45000-(Date.now()-started))));signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();});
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
    const post=method==='POST'&&body!==undefined;
    const r=await fetch(endpoint,{method,headers:{Accept:'application/json','X-Portal-Session':session,...(post?{'Content-Type':'application/json'}:{})},...(post?{body}:{}),cache:'no-store',redirect:'error',signal:abort.signal});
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
   let handoff=method==='GET'&&new URL(endpoint,origin).pathname==='/api/connect/status'?endpoint:null;
   const advertised=response.headers.get('X-Portal-Status-Url');
   if(advertised){try{const next=new URL(advertised,origin);if(next.origin===origin&&next.pathname==='/api/connect/status'&&next.searchParams.get('attemptId'))handoff=next.href;}catch{}}
   onReady?.(handoff);
   return target.href;
  }
  if(response.status===202&&result?.code==='PORTAL_GRANT_PENDING'){
   let next:URL;try{next=new URL(result.statusUrl,origin);}catch{throw new PortalConnectionError('Địa chỉ theo dõi kết nối không hợp lệ.',portalUrl);}
   if(next.origin!==origin||next.pathname!=='/api/connect/status')throw new PortalConnectionError('Địa chỉ theo dõi kết nối không hợp lệ.',portalUrl);
   endpoint=next.href;method='GET';onPending(result.state);
   const fast=Number(response.headers.get('X-Portal-Poll-After-Ms'));
   const delay=Number.isFinite(fast)&&fast>=250&&fast<=1000?Math.max(fast,Date.now()-started<5000?250:1000):Math.min(2000,Math.max(500,(Number(response.headers.get('Retry-After'))||1)*1000));
   await pause(delay);continue;
  }
  if(response.status===202&&result?.code==='UNIFI_AUTHORIZATION_PENDING'){
   // Legacy servers accept a GET; no status-only contract was advertised. A body-carried
   // request keeps POSTing so its context never moves into the URL.
   if(body===undefined)method='GET';
   onPending();await pause(Math.min(2000,Math.max(500,(Number(response.headers.get('Retry-After'))||1)*1000)));continue;
  }
  throw new PortalConnectionError(typeof result?.error==='string'?result.error:'Phiên WiFi đã thay đổi. Hãy mở lại trang kết nối.',portalUrl);
 }
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 throw new PortalConnectionError('Điểm phát chưa xác nhận Internet. Hãy bấm Thử lại hoặc mở lại trang WiFi.',portalUrl);
}
