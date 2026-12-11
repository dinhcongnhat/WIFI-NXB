import {createHash,randomUUID} from 'node:crypto';
import type {ApWorkLimits,ApWorkMode,ApWorkPriority} from './ap-work-scheduler';
export const AP_ADMISSION_ACQUIRE=`
local clock=redis.call('TIME')
local now=tonumber(clock[1])*1000+math.floor(tonumber(clock[2])/1000)
for i=1,5 do redis.call('ZREMRANGEBYSCORE',KEYS[i],'-inf',now) end
local blocked=redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[4])
  or (ARGV[2]=='background' and redis.call('ZCARD',KEYS[2])>=tonumber(ARGV[5]))
  or redis.call('ZCARD',KEYS[4])>0
  or (ARGV[3]=='write' and redis.call('ZCARD',KEYS[3])>0)
  or (ARGV[3]=='read' and (redis.call('ZCARD',KEYS[3])>=tonumber(ARGV[6]) or redis.call('ZCARD',KEYS[5])>0))
if blocked then
  -- Write-pending barrier: a waiting writer (renewed on every poll) holds new reads back.
  if ARGV[3]=='write' then redis.call('ZADD',KEYS[5],now+1000,ARGV[1]); redis.call('PEXPIRE',KEYS[5],21000) end
  return 0
end
redis.call('ZREM',KEYS[5],ARGV[1])
local expires=now+20000
redis.call('ZADD',KEYS[1],expires,ARGV[1])
if ARGV[2]=='background' then redis.call('ZADD',KEYS[2],expires,ARGV[1]) end
if ARGV[3]=='write' then redis.call('ZADD',KEYS[4],expires,ARGV[1]) else redis.call('ZADD',KEYS[3],expires,ARGV[1]) end
for i=1,4 do redis.call('PEXPIRE',KEYS[i],21000) end
return 1`;
export const AP_ADMISSION_RELEASE="for i=1,5 do redis.call('ZREM',KEYS[i],ARGV[1]) end return 1";
type Evaluate=(script:string,keyCount:number,...args:(string|number)[])=>Promise<unknown>;
/** Leases outlive the enforced 15s operation maximum. Crash expiry cannot unlock a live SSH operation. */
export async function acquireDistributedApWork(key:string,priority:ApWorkPriority,mode:ApWorkMode,deadlineMs:number,evaluate?:Evaluate,limits:ApWorkLimits={active:32,background:4,readsPerAp:8}):Promise<()=>Promise<void>>{
 const run:Evaluate=evaluate??(async(script,count,...args)=>{const {redis}=await import('@/lib/redis');return redis.eval(script,count,...args);});
 const prefix='unifi:ap-work:{admission}:',ap=createHash('sha256').update(key).digest('hex'),keys=[prefix+'all',prefix+'background',prefix+ap+':reads',prefix+ap+':write',prefix+ap+':write-pending'],owner=randomUUID(),until=Date.now()+deadlineMs;
 while(Date.now()<until){
  const remaining=until-Date.now();let timer:ReturnType<typeof setTimeout>|undefined;
  const acquired=await Promise.race([run(AP_ADMISSION_ACQUIRE,5,...keys,owner,priority,mode,limits.active,limits.background,limits.readsPerAp),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('AP work queue deadline exceeded')),remaining);})]).finally(()=>{if(timer)clearTimeout(timer);});
  if(Number(acquired)===1){let released=false;return async()=>{if(released)return;released=true;let releaseTimer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([run(AP_ADMISSION_RELEASE,5,...keys,owner),new Promise<void>(resolve=>{releaseTimer=setTimeout(resolve,1000);})]).catch(()=>{});}finally{if(releaseTimer)clearTimeout(releaseTimer);}};}
  if(acquired!==0&&acquired!=='0')throw Error('Invalid AP work admission response');
  await new Promise(resolve=>setTimeout(resolve,Math.min(25,Math.max(1,until-Date.now()))));
 }
 throw Error('AP work queue deadline exceeded');
}
