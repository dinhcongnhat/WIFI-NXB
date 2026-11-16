/** Browser counterpart to the existing multipart API. Not imported by Portal. */
const aborted=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');};
const delay=(ms:number,signal?:AbortSignal)=>new Promise<void>((resolve,reject)=>{aborted(signal);const stop=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);signal?.addEventListener('abort',stop,{once:true});});
export async function retryMediaRequest<T>(request:()=>Promise<T>,signal?:AbortSignal,wait:(ms:number,signal?:AbortSignal)=>Promise<void>=delay):Promise<T>{
 for(let i=0;;i++){aborted(signal);try{const value=await request();aborted(signal);return value;}catch(error){aborted(signal);const status=(error as {status?:number}).status;if(i>=3||status&&status<500&&![408,429].includes(status))throw error;await wait(400*2**i,signal);}}
}
export async function uploadMedia(file:File,options:{signal?:AbortSignal;token?:string;folderId?:string;transport?:typeof fetch;wait?:(ms:number,signal?:AbortSignal)=>Promise<void>}={}){
 const {signal,token,folderId}=options,transport=options.transport||fetch,wait=options.wait||delay;aborted(signal);
 const call=async(path:string,init:RequestInit={})=>retryMediaRequest(async()=>{const response=await transport(path,{...init,signal,headers:{...(token?{Authorization:'Bearer '+token}:{}),...init.headers}});const value=await response.json();if(!response.ok||value.success===false)throw Object.assign(new Error(value.error||'Không tải được media'),{status:response.status});return value;},signal,wait);
 let state=await call('/api/media/uploads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name,type:file.type,size:file.size,folderId})});
 if(typeof state.id!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(state.id))throw new Error('Invalid upload identifier');
 const path='/api/media/uploads/'+state.id,partSize=Number(state.partSize);
 if(!Number.isSafeInteger(partSize)||partSize<1||partSize>16*1024*1024)throw new Error('Invalid upload part size');
 const count=Math.ceil(file.size/partSize);if(count>10000)throw new Error('Too many parts');
 const existing=new Set((state.parts||[]).map((p:{number:number})=>p.number));
 for(let first=0;first<count;first+=2){
  const indices=[first,first+1].filter(i=>i<count&&!existing.has(i+1));
  const prepared=await Promise.all(indices.map(async index=>{aborted(signal);const blob=file.slice(index*partSize,Math.min(file.size,(index+1)*partSize));const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());return {index,blob,checksum:Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')};}));
  await Promise.all(prepared.map(({index,blob,checksum})=>call(path+'/parts/'+(index+1),{method:'PUT',headers:{'Content-Type':'application/octet-stream','X-Part-Sha256':checksum},body:blob})));
 }
 state=await call(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'complete'})});
 const until=Date.now()+15*60*1000;
 while(state.status!=='ready'){aborted(signal);if(['failed','cancelled','expired'].includes(state.status)||Date.now()>=until)throw new Error(state.error||'Không hoàn tất xử lý media');await wait(1000,signal);state=await call(path);}
 aborted(signal);if(typeof state.data?.url!=='string'||!state.data.url.startsWith('/api/media/'))throw new Error('Invalid media output');return state.data;
}
