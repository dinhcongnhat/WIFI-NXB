import {createHash} from 'node:crypto';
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
export async function consumeAdminLoginAttempt(username:string,source:string,store:RedisEval,options:{prefix?:string;windowMs?:number}={}):Promise<{allowed:boolean;unavailable:boolean;retryAfter:number}>{
 const prefix=options.prefix??'auth:login:v1:',windowMs=options.windowMs??15*60*1000;
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const result=await Promise.race([
   store.eval(SCRIPT,2,prefix+'account:'+hash(username.trim().toLowerCase()),prefix+'source:'+hash(source),windowMs,10,60),
   new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Rate limiter unavailable')),1500);})
  ]);
  if(!Array.isArray(result)||result.length!==2||![0,1].includes(result[0])||typeof result[1]!=='number'||!Number.isFinite(result[1])||result[1]<0||result[0]===1&&result[1]<1)throw Error('Invalid limiter result');
  return {allowed:result[0]===0,unavailable:false,retryAfter:Math.ceil(result[1]/1000)};
 }catch{return {allowed:false,unavailable:true,retryAfter:5};}
 finally{if(timer)clearTimeout(timer);}
}
