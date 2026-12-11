import https from 'node:https';
import { assertSafeDeviceTarget } from './egress';
const MAX_DEVICE_RESPONSE=20*1024*1024;
/** fetch() path with the same redirect and size limits as the https.request path (F-4ff8bd8ed2). */
async function boundedFetch(url:string,init:RequestInit):Promise<Response>{
 const response=await fetch(url,{...init,redirect:'manual'});
 if(response.status>=300&&response.status<400){await response.body?.cancel().catch(()=>{});throw new Error('Device redirects are not allowed');}
 if(!response.body)return response;
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_DEVICE_RESPONSE){await reader.cancel().catch(()=>{});throw new Error('Device response exceeds size limit');}chunks.push(value);}
 const status=response.status;
 return new Response(status===204||status===205||status===304?null:Buffer.concat(chunks),{status,statusText:response.statusText,headers:response.headers});
}
/** Certificate bypass is scoped to this HTTPS request; never alter process TLS policy. */
export async function deviceFetch(url:string,init:RequestInit={},allowInvalidCertificate=false):Promise<Response>{
 const protocol=new URL(url).protocol;
 if(protocol!=='https:'&&protocol!=='http:')throw new Error('Unsupported device URL scheme');
 // Enforce DNS-verified SSRF egress guard in production and when explicitly enabled in tests (F-03 / F-07).
 if(process.env.NODE_ENV!=='test'||process.env.ENFORCE_DEVICE_EGRESS==='true'){
  await assertSafeDeviceTarget(url);
 }
 // A legacy global bypass must never override this connection's verified policy.
 if(protocol!=='https:' || (!allowInvalidCertificate && process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0'))return boundedFetch(url,init);
 return new Promise((resolve,reject)=>{
  const request=https.request(url,{method:init.method||'GET',headers:Object.fromEntries(new Headers(init.headers).entries()),rejectUnauthorized:!allowInvalidCertificate,signal:init.signal||undefined},response=>{
   if(response.statusCode&&response.statusCode>=300&&response.statusCode<400){response.resume();reject(new Error('Device redirects are not allowed'));return;}
   const chunks:Buffer[]=[];let size=0;
   response.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>MAX_DEVICE_RESPONSE){request.destroy(new Error('Device response exceeds size limit'));return;}chunks.push(chunk);});
   response.on('error',reject);response.on('end',()=>{const headers=new Headers();for(const [key,value]of Object.entries(response.headers)){if(Array.isArray(value))value.forEach(v=>headers.append(key,v));else if(value!==undefined)headers.set(key,value);}const status=response.statusCode||502;resolve(new Response(status===204||status===205||status===304?null:Buffer.concat(chunks),{status,headers}));});
  });
  request.on('error',reject);
  if(init.body!==undefined&&init.body!==null){if(typeof init.body!=='string'){request.destroy(new Error('Unsupported device request body'));return;}request.write(init.body);}
  request.end();
 });
}
