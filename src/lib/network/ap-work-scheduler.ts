export type ApWorkPriority='interactive'|'background';
export type ApWorkMode='read'|'write';
type Waiter={key:string;priority:ApWorkPriority;mode:ApWorkMode;resolve:(release:()=>void)=>void;reject:(error:Error)=>void;timer?:ReturnType<typeof setTimeout>};
/** Process-local admission control. Authentication and fresh evidence remain per operation. */
export class ApWorkScheduler {
 private active=0;private background=0;private aps=new Map<string,{reads:number;write:boolean}>();private queue:Waiter[]=[];
 acquire(key:string,priority:ApWorkPriority,mode:ApWorkMode,timeoutMs=5000):Promise<()=>void>{
  if(this.queue.length>=512)return Promise.reject(Error('AP work queue full'));
  return new Promise((resolve,reject)=>{const entry:Waiter={key,priority,mode,resolve,reject};entry.timer=setTimeout(()=>{this.queue=this.queue.filter(item=>item!==entry);reject(Error('AP work queue deadline exceeded'));this.drain();},timeoutMs);this.queue.push(entry);this.drain();});
 }
 private drain(){
  this.queue.sort((a,b)=>Number(a.priority==='background')-Number(b.priority==='background'));
  for(let i=0;i<this.queue.length;){
   const entry=this.queue[i],ap=this.aps.get(entry.key)??{reads:0,write:false};
   if(this.active>=12||(entry.priority==='background'&&this.background>=4)||ap.write||(entry.mode==='write'?ap.reads>0:ap.reads>=2)){i++;continue;}
   this.queue.splice(i,1);if(entry.timer)clearTimeout(entry.timer);this.active++;if(entry.priority==='background')this.background++;
   if(entry.mode==='write')ap.write=true;else ap.reads++;this.aps.set(entry.key,ap);let released=false;
   entry.resolve(()=>{if(released)return;released=true;this.active--;if(entry.priority==='background')this.background--;if(entry.mode==='write')ap.write=false;else ap.reads--;if(!ap.write&&!ap.reads)this.aps.delete(entry.key);this.drain();});
  }
 }
}
export const apWorkScheduler=new ApWorkScheduler();
/** Shared Redis guard spans backend, frontend and worker processes when enabled. */
export async function acquireApWork(key:string,priority:ApWorkPriority,mode:ApWorkMode,deadlineMs:number):Promise<()=>Promise<void>>{
 const start=Date.now(),releaseLocal=await apWorkScheduler.acquire(key,priority,mode,deadlineMs);
 try{
  const remaining=deadlineMs-(Date.now()-start);if(remaining<=0)throw Error('AP work queue deadline exceeded');
  const releaseGlobal=process.env.UNIFI_AP_SSH_DISTRIBUTED_LIMITS==='true'?await (await import('./ap-distributed-admission')).acquireDistributedApWork(key,priority,mode,remaining):undefined;
  let released=false;return async()=>{if(released)return;released=true;try{if(releaseGlobal)await releaseGlobal();}finally{releaseLocal();}};
 }catch(error){releaseLocal();throw error;}
}
