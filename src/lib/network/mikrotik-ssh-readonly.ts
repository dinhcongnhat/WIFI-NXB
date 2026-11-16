import {EventEmitter} from 'node:events';
import type {Duplex,Readable} from 'node:stream';
import {isIP} from 'node:net';
import {prisma} from '@/lib/prisma';
import type {ResolvedConnection} from './connections';
import {normalizeMac,validMac} from './campaign-hotspot-policy';
import {acquireApWork,type ApWorkPriority} from './ap-work-scheduler';
export type MikrotikReadPath='/interface'|'/interface/bridge/host'|'/ip/neighbor'|'/interface/ethernet'|'/system/resource'|'/system/identity'|'/interface/bridge'|'/interface/bridge/port';
type Row=Record<string,unknown>;
interface Channel extends Duplex {stderr:Readable}
interface Ssh extends EventEmitter {connect(options:Record<string,unknown>):void;exec(command:string,callback:(error:Error|undefined,channel:Channel)=>void):void;end():void;destroy():void}
const {Client}=require('ssh2') as {Client:new()=>Ssh};
const allowed=new Set<MikrotikReadPath>(['/interface','/interface/bridge/host','/ip/neighbor','/interface/ethernet','/system/resource','/system/identity','/interface/bridge','/interface/bridge/port']);
/** Saved private endpoint, existing host pin, current local MAC attestation, fixed read-only commands. */
export async function readPinnedMikrotikSnapshot(connection:ResolvedConnection,paths:readonly MikrotikReadPath[],deadlineMs=3000,priority:ApWorkPriority='interactive'):Promise<Partial<Record<MikrotikReadPath,Row[]>>>{
 const host=new URL(connection.baseUrl).hostname;
 if(connection.provider!=='MIKROTIK'||isIP(host)!==4||!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)||!connection.username||!connection.credentials.password||paths.length>8||paths.some(path=>!allowed.has(path))||!Number.isInteger(deadlineMs)||deadlineMs<500||deadlineMs>15000)throw Error('Invalid managed switch read');
 const setting=await prisma.systemSetting.findUnique({where:{key:`mikrotik:ssh-host:${connection.id}`}}),pin=setting?.value as {sha256?:string;mac?:string}|undefined;
 if(!pin||typeof pin.sha256!=='string'||!/^[a-f\d]{64}$/.test(pin.sha256)||!validMac(normalizeMac(pin.mac)))throw Error('Managed switch requires an existing SSH host identity');
 const start=Date.now(),release=await acquireApWork(`mikrotik:${connection.id}`,priority,'read',deadlineMs),client=new Client();
 let timer:ReturnType<typeof setTimeout>|undefined,expired=false;
 try{return await Promise.race([(async()=>{
  await new Promise<void>((resolve,reject)=>{client.once('ready',resolve);client.on('error',()=>reject(Error('Managed switch SSH unavailable')));client.connect({host,port:22,username:connection.username,password:connection.credentials.password,readyTimeout:deadlineMs,hostHash:'sha256',hostVerifier:(hash:string)=>hash===pin.sha256});});
  const run=(path:MikrotikReadPath)=>new Promise<Row[]>((resolve,reject)=>{if(expired){reject(Error('Managed switch deadline exceeded'));return;}client.exec(`:put [:serialize to=json [${path}/print as-value]]`,(error,channel)=>{if(error){reject(Error('Managed switch read unavailable'));return;}let output='';channel.on('data',(chunk:Buffer)=>{output+=chunk.toString();if(output.length>2*1024*1024){client.destroy();reject(Error('Managed switch response too large'));}});channel.stderr.on('data',()=>{});channel.on('error',()=>reject(Error('Managed switch read failed')));channel.on('close',(code:number)=>{try{if(code!==0)throw Error();const parsed=JSON.parse(output.trim());const rows=path==='/system/resource'||path==='/system/identity'?(Array.isArray(parsed)?parsed:[parsed]):parsed;if(!Array.isArray(rows)||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error();resolve(rows);}catch{reject(Error('Invalid managed switch evidence'));}});channel.end();});});
  const interfaces=await run('/interface');if(!interfaces.some(row=>normalizeMac(row['mac-address'])===normalizeMac(pin.mac)))throw Error('Managed switch identity mismatch');
  const entries=await Promise.all(Array.from(new Set(paths.filter(path=>path!=='/interface'))).map(async path=>[path,await run(path)] as const));
  return {'/interface':interfaces,...Object.fromEntries(entries)};
 })(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{expired=true;client.destroy();reject(Error('Managed switch deadline exceeded'));},Math.max(1,deadlineMs-(Date.now()-start)));})]);}
 finally{if(timer)clearTimeout(timer);client.end();await release();}
}
