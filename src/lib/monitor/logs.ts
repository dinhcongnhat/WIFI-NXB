import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { fingerprint } from './core';
const secretNames='password|passwd|passphrase|secret|token|authorization|cookie|api[-_]?key|credential|wpa[-_]?psk|private[-_]?key|preshared[-_]?key|community';
const secretKey=new RegExp(secretNames,'i');
const secretAssignment=new RegExp(`((?:${secretNames})["']?\\s*[=:]\\s*)(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|[^\\s,;}]+)`,'gi');
/** PostgreSQL rejects NUL and lone surrogates (a poison row stalls the drain); control/ESC bytes forge
 * terminal output. Tab/CR/LF are kept for stack traces (F-41573f0da9, F-61c69d0ffb). */
export function sanitizeLogText(value:string):string{
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,'\uFFFD');
}
export function redactLog(value:unknown,depth=0):any {
  if(depth>8)return '[depth limit]';
  // Truncate before the regexes; ':' is excluded from the URL user part so it cannot backtrack quadratically (F-b87ce0e661).
  if(typeof value==='string') return sanitizeLogText(value.slice(0,12000)).replace(/\b(Bearer|Basic)\s+\S+/gi,'$1 [REDACTED]').replace(secretAssignment,'$1[REDACTED]').replace(/([a-z][a-z\d+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi,'$1[REDACTED]@');
  if(Array.isArray(value))return value.slice(0,100).map(v=>redactLog(v,depth+1));
  if(value instanceof Error)return {name:value.name,message:redactLog(value.message),stack:redactLog(value.stack)};
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,100).map(([k,v])=>[sanitizeLogText(k),secretKey.test(k)?'[REDACTED]':redactLog(v,depth+1)]));
  return value;
}
export interface LogInput {source:string;severity:string;message:string;occurredAt?:string;connectionId?:string;deviceId?:string;metadata?:Record<string,unknown>;fingerprint?:string}
export async function persistLog(input:LogInput) {
  const safe=redactLog(input) as LogInput;
  const data={...safe,occurredAt:safe.occurredAt?new Date(safe.occurredAt):new Date(),metadata:JSON.parse(JSON.stringify(safe.metadata||{})) as Prisma.InputJsonValue};
  if(Number.isNaN(data.occurredAt.getTime())) data.occurredAt=new Date();
  if(safe.fingerprint) await prisma.operationalLog.upsert({where:{fingerprint:safe.fingerprint},create:data,update:{}});
  else await prisma.operationalLog.create({data});
}
export async function enqueueLog(input:LogInput) {
  const safe=redactLog({...input,occurredAt:input.occurredAt||new Date().toISOString(),fingerprint:input.fingerprint||randomUUID()});
  try { await redis.multi().lpush('monitor:logs',JSON.stringify(safe)).ltrim('monitor:logs',0,9999).exec(); }
  catch { process.stdout.write(`${JSON.stringify({...safe,queue:'unavailable'})}\n`); }
}
const DRAIN_ATTEMPTS=5;
async function deadLetter(value:string){
  await redis.multi().lpush('monitor:logs:dead',value).ltrim('monitor:logs:dead',0,999).lrem('monitor:logs:processing',1,value).exec();
  console.warn('[monitor-logs] dead-lettered an unpersistable log entry');
}
export async function drainLogs() {
  // RPOPLPUSH retains an in-flight entry until persistence succeeds, including across restart.
  for(let i=0;i<500;i++) {
    let value=await redis.lindex('monitor:logs:processing',-1);
    if(!value) value=await redis.rpoplpush('monitor:logs','monitor:logs:processing');
    if(!value)break;
    let row:any;
    // An unparsable entry can never succeed: dead-letter it instead of blocking the queue (F-41573f0da9).
    try{row=JSON.parse(value);if(!row||typeof row!=='object'||Array.isArray(row))throw new Error('not an object');}
    catch{await deadLetter(value);continue;}
    try {await persistLog({...row,fingerprint:row.fingerprint||fingerprint({queue:value})});await redis.lrem('monitor:logs:processing',1,value);}
    catch(error){
      const attempts=await redis.incr(`monitor:logs:attempts:${fingerprint({queue:value})}`);
      await redis.expire(`monitor:logs:attempts:${fingerprint({queue:value})}`,86400);
      if(attempts>=DRAIN_ATTEMPTS){await deadLetter(value);continue;}
      throw new Error(`Operational log drain failed: ${error instanceof Error?error.name:'error'}`);
    }
  }
}
