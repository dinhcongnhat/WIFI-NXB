import {connectPortalInline} from './portal-connect-client';
/** Per rendered Portal only. Share in-flight work; retain a confirmed handoff briefly. */
export function createPreparedPortalConnect(){
 type Entry={abort:AbortController;promise:Promise<string>;target?:string;statusUrl?:string;readyAt?:number;listeners:Set<(state?:string)=>void>};
 const entries=new Map<string,Entry>();
 const key=(url:string)=>{const identity=new URL(url);identity.searchParams.delete('countdownElementId');identity.searchParams.sort();return identity.toString();};
 const ready=(url:string):string|undefined=>{
  const entry=entries.get(key(url));
  return entry?.target&&entry.readyAt!==undefined&&Date.now()-entry.readyAt<=15000?entry.target:undefined;
 };
 return {
  ready,
  handoff(url:string):string|undefined{return ready(url)?entries.get(key(url))?.statusUrl:undefined;},
  prepare(url:string,onPending?:(state?:string)=>void):Promise<string>{
   const identity=key(url),cached=entries.get(identity);
   if(cached&&(!cached.target||ready(url))){if(onPending)cached.listeners.add(onPending);return cached.promise;}
   const abort=new AbortController(),listeners=new Set<(state?:string)=>void>();if(onPending)listeners.add(onPending);
   const entry:Entry={abort,listeners,promise:Promise.resolve('')};
   entry.promise=connectPortalInline(url,abort.signal,state=>{for(const listener of listeners)listener(state);},statusUrl=>{
    if(!statusUrl)return;
    const status=new URL(statusUrl),original=new URL(url),id=status.searchParams.get('attemptId'),session=original.searchParams.get('portalSessionId')||original.searchParams.get('sessionId');
    if(!id||!session)return;
    const handoff=new URL('/api/connect/status',original.origin);handoff.searchParams.set('attemptId',id);handoff.searchParams.set('portalSessionId',session);entry.statusUrl=handoff.toString();
   }).then(target=>{
    if(!abort.signal.aborted){entry.target=target;entry.readyAt=Date.now();}return target;
   }).catch(error=>{if(entries.get(identity)===entry)entries.delete(identity);throw error;});
   entries.set(identity,entry);return entry.promise;
  },
  clear(){for(const entry of entries.values())entry.abort.abort();entries.clear();},
 };
}
