export type ApWorkPriority='interactive'|'background';
export type ApWorkMode='read'|'write';
type Waiter={key:string;priority:ApWorkPriority;mode:ApWorkMode;resolve:(release:()=>void)=>void;reject:(error:Error)=>void;timer?:ReturnType<typeof setTimeout>};
export interface ApWorkLimits {active:number;background:number;readsPerAp:number}
const intEnv=(name:string,fallback:number,min:number,max:number)=>{const v=Number(process.env[name]);return Number.isInteger(v)&&v>=min&&v<=max?v:fallback;};
/** Measured 16/11/2026 on the T11 U6 APs with mca-dump sharing: 8 concurrent
 * reads/AP give ~24-27 evidence reads/s at p95 < 0.5 s and ~60% AP CPU under
 * sustained maximum load; more concurrency only adds latency. Writes stay exclusive. */
export function apWorkLimits():ApWorkLimits{
 return {active:intEnv('UNIFI_AP_SSH_MAX_ACTIVE',32,1,64),background:intEnv('UNIFI_AP_SSH_MAX_BACKGROUND',4,1,32),readsPerAp:intEnv('UNIFI_AP_SSH_MAX_READS_PER_AP',8,1,16)};
}
/** Process-local admission control. Authentication and fresh evidence remain per operation. */
export class ApWorkScheduler {
 constructor(private limits:ApWorkLimits=apWorkLimits()){}
 private active=0;private background=0;private aps=new Map<string,{reads:number;write:boolean}>();private queue:Waiter[]=[];
 acquire(key:string,priority:ApWorkPriority,mode:ApWorkMode,timeoutMs=5000):Promise<()=>void>{
  if(this.queue.length>=512)return Promise.reject(Error('AP work queue full'));
  return new Promise((resolve,reject)=>{const entry:Waiter={key,priority,mode,resolve,reject};entry.timer=setTimeout(()=>{this.queue=this.queue.filter(item=>item!==entry);reject(Error('AP work queue deadline exceeded'));this.drain();},timeoutMs);this.queue.push(entry);this.drain();});
 }
 private drain(){
  this.queue.sort((a,b)=>Number(a.priority==='background')-Number(b.priority==='background'));
  // Write-pending barrier: once a revocation waits on an AP, new reads queue behind it.
  const writesWaiting=new Set(this.queue.filter(entry=>entry.mode==='write').map(entry=>entry.key));
  for(let i=0;i<this.queue.length;){
   const entry=this.queue[i],ap=this.aps.get(entry.key)??{reads:0,write:false};
   if(this.active>=this.limits.active||(entry.priority==='background'&&this.background>=this.limits.background)||ap.write||(entry.mode==='write'?ap.reads>0:ap.reads>=this.limits.readsPerAp||writesWaiting.has(entry.key))){i++;continue;}
   this.queue.splice(i,1);if(entry.timer)clearTimeout(entry.timer);this.active++;if(entry.priority==='background')this.background++;
   if(entry.mode==='write'&&!this.queue.some(item=>item.mode==='write'&&item.key===entry.key))writesWaiting.delete(entry.key);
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
  const releaseGlobal=process.env.UNIFI_AP_SSH_DISTRIBUTED_LIMITS==='true'?await (await import('./ap-distributed-admission')).acquireDistributedApWork(key,priority,mode,remaining,undefined,apWorkLimits()):undefined;
  let released=false;return async()=>{if(released)return;released=true;try{if(releaseGlobal)await releaseGlobal();}finally{releaseLocal();}};
 }catch(error){releaseLocal();throw error;}
}
