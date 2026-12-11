import {createHash} from 'node:crypto';
import {NextResponse} from 'next/server';
import {redis} from '@/lib/redis';
import {resolveSealedRequestSource} from '@/lib/network/portal-source';
interface RedisEval {eval(script:string,keyCount:number,...args:(string|number)[]):Promise<unknown>}

// Fixed one-minute window per key, shared across workers through Redis.
const SCRIPT=`
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return {n, ttl}
`;
const WINDOW_MS=60_000;
/** Requests per minute. Portal limits are per guest IP; one meeting guest never shares a bucket with another. */
export const REQUEST_LIMITS={
 admin:600,         // signed-in admin API calls per account (dashboards poll several endpoints)
 portalRead:240,    // portal page data, connection status polling, CAPPORT
 portalWrite:30,    // WiFi grant, portal login, attendance submit, video events
 media:600,         // public media objects (video playback issues many Range requests)
} as const;
export type RequestBucket=keyof typeof REQUEST_LIMITS;
export const requestRateLimitEnabled=(env:Record<string,string|undefined>=process.env)=>env.REQUEST_RATE_LIMIT_ENABLED!=='false';

/** Fails open: an unavailable Redis must not take the WiFi portal down with it. */
export async function consumeRequestBudget(bucket:RequestBucket,subject:string,store:RedisEval=redis):Promise<{allowed:boolean;retryAfter:number}>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const key='rl:v1:'+bucket+':'+createHash('sha256').update(subject).digest('hex');
  const result=await Promise.race([store.eval(SCRIPT,1,key,WINDOW_MS),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),300);})]);
  if(!Array.isArray(result)||typeof result[0]!=='number'||typeof result[1]!=='number')return {allowed:true,retryAfter:0};
  return {allowed:result[0]<=REQUEST_LIMITS[bucket],retryAfter:Math.max(1,Math.ceil(result[1]/1000))};
 }catch{return {allowed:true,retryAfter:0};}
 finally{if(timer)clearTimeout(timer);}
}
export function tooManyRequests(retryAfter:number):NextResponse{
 return NextResponse.json({success:false,error:`Bạn thao tác quá nhanh. Vui lòng thử lại sau ${retryAfter} giây.`},{status:429,headers:{'Retry-After':String(retryAfter),'Cache-Control':'no-store'}});
}
/**
 * Limits a public route by the Caddy-sealed client IP. Requests without a seal
 * (internal callers, misconfigured proxy) are not grouped into one shared bucket.
 */
export function withSourceRateLimit<R extends Request,A extends unknown[]>(bucket:RequestBucket,handler:(req:R,...rest:A)=>Promise<Response>|Response){
 return async function limited(req:R,...rest:A):Promise<Response>{
  if(requestRateLimitEnabled()){
   const source=resolveSealedRequestSource(req);
   if(source){const budget=await consumeRequestBudget(bucket,source);if(!budget.allowed)return tooManyRequests(budget.retryAfter);}
  }
  return handler(req,...rest);
 };
}
