import { open, readdir, stat } from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';
import { prisma } from '@/lib/prisma';
import { fingerprint } from './core';
import { persistLog } from './logs';
export interface TailCheckpoint {inode:string;offset:number;prefix:string;generation:string}
export function shouldReset(checkpoint:TailCheckpoint,size:number,prefix:string) { return size<checkpoint.offset || (checkpoint.prefix!==prefix && checkpoint.offset>0); }
const SEVERITIES:Record<string,string>={emerg:'emerg',emergency:'emerg',panic:'emerg',alert:'alert',crit:'crit',critical:'crit',err:'error',error:'error',warn:'warning',warning:'warning',notice:'notice',info:'info',informational:'info',debug:'debug'};
const FUTURE_SKEW_MS=5*60000,PER_SENDER_LINES=1000,MAX_BUFFER=4*1024*1024;
const text=(v:unknown)=>typeof v==='string'?v:v==null?'':typeof v==='number'||typeof v==='boolean'?String(v):'';
/** Untrusted syslog fields: canonical severity, no forged future timestamps, device named by the
 * sender address syslog-ng observed rather than the self-reported HOST (F-61c69d0ffb). */
function syslogEntry(raw:string,now:number){
  let row:any;try{row=JSON.parse(raw);}catch{row=null;}
  const parsed=!!row&&typeof row==='object'&&!Array.isArray(row);if(!parsed)row={message:raw};
  const at=Date.parse(text(row.timestamp||row.ISODATE));
  const sender=text(row.sender||row.SOURCEIP).slice(0,64);
  return {
    severity:SEVERITIES[text(row.severity||row.level).toLowerCase()]??(parsed?'info':'warning'),
    message:text(row.message||row.MESSAGE)||raw,
    occurredAt:Number.isFinite(at)&&at<=now+FUTURE_SKEW_MS?new Date(at).toISOString():new Date(now).toISOString(),
    deviceId:sender||undefined,
    metadata:{sender,host:text(row.host||row.HOST).slice(0,255),facility:text(row.facility).slice(0,32),parseError:!parsed,...(Number.isFinite(at)&&at>now+FUTURE_SKEW_MS?{reportedTimestamp:text(row.timestamp||row.ISODATE).slice(0,64)}:{})},
  };
}
/** Data errors are skipped (offset still advances); connection/pool errors stop the run for a retry (F-9b4ace719c). */
function transientDbError(error:any):boolean{const name=error?.constructor?.name??'',code=String(error?.code??'');return name==='PrismaClientInitializationError'||name==='PrismaClientRustPanicError'||/^P1/.test(code)||code==='P2024';}
export async function tailSyslog(path=process.env.MONITOR_SYSLOG_PATH||'/var/log/network/devices.ndjson') {
  const directory=dirname(path),base=basename(path);
  let names:string[];try{names=await readdir(directory);}catch(e:any){if(e.code==='ENOENT')return {available:false,lines:0};throw e;}
  const files=await Promise.all(names.filter(n=>n===base||n.startsWith(`${base}.`)).filter(n=>!n.endsWith('.gz')).map(async n=>({path:join(directory,n),info:await stat(join(directory,n))})));
  files.sort((a,b)=>a.info.mtimeMs-b.info.mtimeMs);
  let lines=0;
  // Per-sender budget per run: one flooding device cannot outrun retention (F-0d0fa9a045).
  const perSender=new Map<string,number>(),throttled=new Set<string>();
  for(const file of files){
    const inode=`${file.info.dev}:${file.info.ino}`,key=`syslog:${inode}`;
    const handle=await open(file.path,'r');
    try{
      const head=Buffer.alloc(Math.min(128,file.info.size));await handle.read(head,0,head.length,0);
      // Prefix only covers bytes already consumed, so append to a short file does not reset its checkpoint.
      const saved=await prisma.monitoringCheckpoint.findUnique({where:{key}});
      let cp=saved?.value as unknown as TailCheckpoint|undefined;
      const prefixLength=cp?Math.min(cp.offset,128):head.length;
      const prefix=fingerprint(head.subarray(0,prefixLength).toString('base64'));
      if(!cp||shouldReset(cp,file.info.size,prefix)) {
        cp={inode,offset:0,prefix:'',generation:fingerprint({inode,birth:file.info.birthtimeMs,changed:file.info.ctimeMs})};
        // Save the generation before any row is durable. A producer append changes ctime,
        // but replay after an offset-checkpoint failure must retain the same fingerprints.
        await prisma.monitoringCheckpoint.upsert({where:{key},create:{key,value:{...cp}},update:{value:{...cp}}});
      }
      const buffer=Buffer.alloc(Math.min(file.info.size-cp.offset,MAX_BUFFER));if(!buffer.length)continue;
      await handle.read(buffer,0,buffer.length,cp.offset);
      let consumed=0;
      while(lines<5000){const end=buffer.indexOf(10,consumed);if(end<0)break;
        const raw=buffer.subarray(consumed,end).toString('utf8');const offset=cp.offset+consumed;
        const entry=syslogEntry(raw,Date.now()),sender=entry.metadata.sender||'unknown',count=(perSender.get(sender)??0)+1;perSender.set(sender,count);
        if(count>PER_SENDER_LINES)throttled.add(sender);
        else try{await persistLog({source:'syslog',...entry,fingerprint:fingerprint({inode,generation:cp.generation,offset,raw})});}
        catch(error){if(transientDbError(error))throw error;console.warn('[syslog] skipped an unpersistable line',{offset});}
        consumed=end+1;lines++;
      }
      // A single line larger than the read window can never complete: skip that window.
      if(!consumed&&buffer.length===MAX_BUFFER){cp.offset+=buffer.length;await prisma.monitoringCheckpoint.upsert({where:{key},create:{key,value:{...cp}},update:{value:{...cp}}});console.warn('[syslog] skipped an oversized line');continue;}
      if(consumed){cp.offset+=consumed;cp.prefix=fingerprint(head.subarray(0,Math.min(cp.offset,128)).toString('base64'));await prisma.monitoringCheckpoint.upsert({where:{key},create:{key,value:{...cp}},update:{value:{...cp}}});}
    }finally{await handle.close();}
    if(lines>=5000)break;
  }
  for(const sender of throttled)await persistLog({source:'syslog',severity:'warning',message:`Syslog sender throttled: more than ${PER_SENDER_LINES} lines in one collection cycle; excess lines were not stored.`,deviceId:sender,metadata:{sender,throttled:(perSender.get(sender)??0)-PER_SENDER_LINES}}).catch(()=>{});
  return {available:files.length>0,lines};
}
