import {registerSharedCacheReset} from './shared-cache-registry';
/**
 * Short-lived, shared reads of slowly changing UniFi configuration.
 *
 * Portal, CAPPORT and workers each re-read the full device list (~2 MB with 75
 * APs), site settings and WLANs on every request. During a meeting burst this
 * multiplies controller load by the number of arriving phones. These endpoints
 * describe configuration, not authorization: station association and guest
 * grants (stat/sta, stat/guest) are never cached here.
 */
export const CONTROLLER_READ_TTL_MS:Readonly<Record<string,number>>={
 'stat/device':3000,
 'get/setting':5000,
 'rest/wlanconf':3000,
};
type Entry={value?:unknown;expiresAt:number;pending?:Promise<unknown>};
const entries=new Map<string,Entry>();
const keyOf=(scope:string,path:string)=>`${scope}\u0000${path}`;
export function cacheableControllerRead(path:string,method?:string):boolean{
 return (method===undefined||method.toUpperCase()==='GET')&&Object.prototype.hasOwnProperty.call(CONTROLLER_READ_TTL_MS,path);
}
/** Deep-freeze once so every caller can share the same parsed object without a
 * per-request copy (a 2 MB structuredClone per CAPPORT request was 14% of CPU in
 * a 60-request burst). Any accidental mutation throws instead of corrupting peers. */
export function freezeShared<T>(value:T):T{return deepFreeze(value);}
function deepFreeze<T>(value:T):T{
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const child of Object.values(value as object))deepFreeze(child);}
 return value;
}
/** Concurrent misses share one controller request; failures are never cached. */
export async function readControllerCached<T>(scope:string,path:string,load:()=>Promise<T>,now:()=>number=Date.now):Promise<T>{
 const ttl=CONTROLLER_READ_TTL_MS[path];
 if(!ttl)return load();
 const key=keyOf(scope,path),current=entries.get(key);
 if(current&&'value' in current&&current.expiresAt>now())return current.value as T;
 if(current?.pending)return await current.pending as T;
 const pending=load().then(deepFreeze);
 const entry:Entry={expiresAt:0,pending};entries.set(key,entry);
 try{
  const value=await pending;
  if(entries.get(key)===entry)entries.set(key,{value,expiresAt:now()+ttl});
  return value as T;
 }catch(error){
  if(entries.get(key)===entry)entries.delete(key);
  throw error;
 }
}
/** Any write through a site client makes its cached configuration stale. */
export function invalidateControllerReads(scope:string):void{
 const prefix=`${scope}\u0000`;
 for(const key of Array.from(entries.keys()))if(key.startsWith(prefix))entries.delete(key);
}
export function clearControllerReadCache():void{entries.clear();}
registerSharedCacheReset(clearControllerReadCache);
