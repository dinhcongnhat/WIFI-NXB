import {createHash,randomUUID} from 'node:crypto';
import {resolveSealedRequestSource} from './network/portal-source';
interface RedisEval {eval(script:string,keyCount:number,...args:(string|number)[]):Promise<unknown>}
// Both dimensions are checked in one Redis operation, across workers. Reject
// blocked sources before allocating arbitrary account keys for password sprays.
const SCRIPT=`
for _,i in ipairs({2, 1}) do
 local key = KEYS[i]
 local count = redis.call('INCR', key)
 if count == 1 then redis.call('PEXPIRE', key, ARGV[1]) end
 local ttl = redis.call('PTTL', key)
 if ttl < 1 then redis.call('PEXPIRE', key, ARGV[1]); ttl = tonumber(ARGV[1]) end
 if count > tonumber(ARGV[i+1]) then return {1, ttl} end
end
return {0, 0}
`;
export function adminLoginSource(request:Request,env:Record<string,string|undefined>=process.env):string{return resolveSealedRequestSource(request,env)??'unsealed';}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export async function consumeAdminLoginAttempt(username:string,source:string,store:RedisEval,options:{prefix?:string;windowMs?:number;accountLimit?:number;sourceLimit?:number}={}):Promise<{allowed:boolean;unavailable:boolean;retryAfter:number}>{
 const prefix=options.prefix??'auth:login:v1:',windowMs=options.windowMs??15*60*1000;
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  // Unsealed callers have no trustworthy address; never pool them all into one global bucket.
  const sourceKey=source==='unsealed'?'unsealed\n'+username.trim().toLowerCase():source;
  const result=await Promise.race([
   store.eval(SCRIPT,2,prefix+'account:'+hash(username.trim().toLowerCase()),prefix+'source:'+hash(sourceKey),windowMs,options.accountLimit??10,options.sourceLimit??60),
   new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Rate limiter unavailable')),1500);})
  ]);
  if(!Array.isArray(result)||result.length!==2||![0,1].includes(result[0])||typeof result[1]!=='number'||!Number.isFinite(result[1])||result[1]<0||result[0]===1&&result[1]<1)throw Error('Invalid limiter result');
  return {allowed:result[0]===0,unavailable:false,retryAfter:Math.ceil(result[1]/1000)};
 }catch{return {allowed:false,unavailable:true,retryAfter:5};}
 finally{if(timer)clearTimeout(timer);}
}

/*
 * Progressive lockout per account and source: every LOGIN_FAILURES_PER_LOCK
 * wrong passwords or codes lock that pair for 3, 6, 12, 24, 48 then 60 minutes.
 * A success clears the pair; failures are forgotten 24 hours after the last one.
 */
export const LOGIN_FAILURES_PER_LOCK=5;
export const LOGIN_LOCK_BASE_MS=3*60*1000;
export const LOGIN_LOCK_MAX_MS=60*60*1000;
const FAILURE_MEMORY_MS=24*60*60*1000;
const lockKeys=(username:string,source:string,prefix='auth:lockout:v1:')=>{const id=hash(username.trim().toLowerCase()+'\n'+source);return [prefix+'fail:'+id,prefix+'lock:'+id];};
const FAILURE_SCRIPT=`
local n = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[1])
local per = tonumber(ARGV[2])
if n % per ~= 0 then return {n, 0} end
local ms = math.min(tonumber(ARGV[3]) * 2 ^ (n / per - 1), tonumber(ARGV[4]))
redis.call('SET', KEYS[2], n, 'PX', ms)
return {n, ms}
`;
const LOCK_SCRIPT=`return redis.call('PTTL', KEYS[1])`;
const CLEAR_SCRIPT=`return redis.call('DEL', KEYS[1], KEYS[2])`;
async function bounded<T>(work:Promise<T>):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([work,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Rate limiter unavailable')),1500);})]);}
 finally{if(timer)clearTimeout(timer);}
}
/** Remaining lock in seconds (0 when unlocked); null when Redis cannot answer, so callers fail closed. */
export async function adminLoginLockRemaining(username:string,source:string,store:RedisEval):Promise<number|null>{
 try{const ttl=await bounded(store.eval(LOCK_SCRIPT,1,lockKeys(username,source)[1]));if(typeof ttl!=='number'||!Number.isFinite(ttl))return null;return ttl>0?Math.ceil(ttl/1000):0;}catch{return null;}
}
/** Counts a wrong password or code. `lockedFor` is the new lock in seconds, `remaining` the tries left before it. */
export async function recordAdminLoginFailure(username:string,source:string,store:RedisEval&{sadd?(key:string,...members:string[]):Promise<unknown>;pexpire?(key:string,ms:number):Promise<unknown>}):Promise<{lockedFor:number;remaining:number}|null>{
 try{
  const keys=lockKeys(username,source);
  const result=await bounded(store.eval(FAILURE_SCRIPT,2,...keys,FAILURE_MEMORY_MS,LOGIN_FAILURES_PER_LOCK,LOGIN_LOCK_BASE_MS,LOGIN_LOCK_MAX_MS));
  if(!Array.isArray(result)||typeof result[0]!=='number'||typeof result[1]!=='number')return null;
  if(store.sadd&&store.pexpire){
   const idx='auth:lockout-index:v1:'+hash(username.trim().toLowerCase());
   await bounded(Promise.all([store.sadd(idx,...keys),store.pexpire(idx,FAILURE_MEMORY_MS)])).catch(()=>{});
  }
  return {lockedFor:Math.ceil(result[1]/1000),remaining:result[1]>0?LOGIN_FAILURES_PER_LOCK:LOGIN_FAILURES_PER_LOCK-result[0]%LOGIN_FAILURES_PER_LOCK};
 }catch{return null;}
}
const SLOT_SCRIPT=`return redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2])`;
const RELEASE_SCRIPT=`if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;
/**
 * One verification at a time per (account, source): a concurrent burst cannot run more
 * password or code checks than the lockout allows before the failures are recorded.
 * Returns the release function, 'busy' while another attempt runs, or null when Redis cannot answer.
 */
export async function acquireAdminLoginSlot(username:string,source:string,store:RedisEval,ttlMs=15_000):Promise<(()=>Promise<void>)|'busy'|null>{
 const key=lockKeys(username,source,'auth:inflight:v1:')[0],owner=randomUUID();
 try{
  const result=await bounded(store.eval(SLOT_SCRIPT,1,key,owner,ttlMs));
  if(result!=='OK')return result===null?'busy':null;
  return async()=>{try{await bounded(store.eval(RELEASE_SCRIPT,1,key,owner));}catch{}};
 }catch{return null;}
}
export async function clearAdminLoginFailures(username:string,source:string,store:RedisEval):Promise<void>{
 try{await bounded(store.eval(CLEAR_SCRIPT,2,...lockKeys(username,source)));}catch{}
}
/**
 * Targeted emergency unlock (TCVN 14423:2026 4.5.2.2b): clears lockout & login rate-limit keys
 * for a single username without wiping lockouts belonging to other accounts or attackers.
 */
export async function clearAdminLockoutsForUser(
 username:string,
 store:{smembers?(key:string):Promise<string[]>;del?(...keys:string[]):Promise<unknown>},
):Promise<number>{
 if(!store.del)return 0;
 const normalized=username.trim().toLowerCase();
 const idx='auth:lockout-index:v1:'+hash(normalized);
 const indexed=store.smembers?await bounded(store.smembers(idx)).catch(()=>[]):[];
 const keys=new Set<string>([
  idx,
  'auth:login:v1:account:'+hash(normalized),
  ...lockKeys(normalized,'unsealed'),
  ...indexed,
 ]);
 const removed=await bounded(store.del(...Array.from(keys)));
 return typeof removed==='number'?removed:0;
}
/** "3 phút", "1 phút 30 giây", "45 giây". */
export function formatLockDuration(seconds:number):string{
 const minutes=Math.floor(seconds/60),rest=seconds%60;
 return minutes?(rest?`${minutes} phút ${rest} giây`:`${minutes} phút`):`${rest} giây`;
}
