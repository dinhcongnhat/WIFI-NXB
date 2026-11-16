import {randomUUID} from 'node:crypto';
export type Phase='source'|'context'|'authorization'|'controllerLogin'|'inspect'|'lease'|'apSnapshot1'|'apSnapshot2'|'grant'|'statGuest'|'save';
/** A single bounded record per request: caller payloads and exception text never enter diagnostics. */
export function createPortalRequestTiming(route:'portal'|'connect'|'login'|'authorization',clock=()=>performance.now(),write:(...args:unknown[])=>void=console.info){
 const requestId=randomUUID(),started=clock(),phases:Partial<Record<`${Phase}Ms`,number>>={};let finished=false;
 const elapsed=(start:number)=>Math.min(3600000,Math.max(0,Math.round(clock()-start)));
 return {
  requestId,
  async measure<T>(phase:Phase,action:()=>Promise<T>):Promise<T>{
   const start=clock();try{return await action();}finally{const key=`${phase}Ms` as const;phases[key]=Math.min(3600000,(phases[key]??0)+elapsed(start));}
  },
  finish(){if(finished)return;finished=true;write('[portal-timing]',{route,requestId,durationMs:elapsed(started),...phases});}
 };
}
