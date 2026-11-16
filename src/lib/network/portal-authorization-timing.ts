import {AsyncLocalStorage} from 'node:async_hooks';
import {createPortalRequestTiming,type Phase} from '@/lib/portal-request-timing';
const authorizationTiming=new AsyncLocalStorage<ReturnType<typeof createPortalRequestTiming>>();
/** Timings only; no evidence, MAC, consent token or authorization state is cached. */
export async function withPortalAuthorizationTiming<T>(work:()=>Promise<T>):Promise<T>{
 const timing=createPortalRequestTiming('authorization');
 return authorizationTiming.run(timing,async()=>{try{return await work();}finally{timing.finish();}});
}
export function measurePortalAuthorization<T>(stage:Phase,work:()=>Promise<T>):Promise<T>{
 return authorizationTiming.getStore()?.measure(stage,work)??work();
}
