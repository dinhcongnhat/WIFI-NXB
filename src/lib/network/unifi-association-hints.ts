import {redis} from '@/lib/redis';
import {normalizeMac,normalizeSsid,validMac} from './campaign-hotspot-policy';
/** AP locations only. Never cache or infer authorization, source IP or consent. */
export interface AssociationHint {mac:string;apMac:string;ssid:string;wlanId:string;observedAt:number;uptime?:number}
const MAX_AGE=60000,MAX_ROWS=8192,MAX_BYTES=1024*1024;
function key(connectionId:string,site:string){if(![connectionId,site].every(v=>/^[a-zA-Z\d_-]{1,100}$/.test(v)))throw Error('Invalid association hint scope');return `unifi:association-hints:${connectionId}:${site}`;}
function hint(value:unknown,now:number):AssociationHint|null{
 const v=value as AssociationHint;if(!v||!validMac(normalizeMac(v.mac))||!validMac(normalizeMac(v.apMac))||typeof v.ssid!=='string'||!normalizeSsid(v.ssid)||v.ssid.length>128||typeof v.wlanId!=='string'||!/^[a-zA-Z\d_-]{1,100}$/.test(v.wlanId)||!Number.isFinite(v.observedAt)||v.observedAt<now-MAX_AGE||v.observedAt>now+5000)return null;
 return {mac:normalizeMac(v.mac),apMac:normalizeMac(v.apMac),ssid:normalizeSsid(v.ssid),wlanId:v.wlanId,observedAt:v.observedAt,...(typeof v.uptime==='number'&&Number.isFinite(v.uptime)&&v.uptime>=0?{uptime:v.uptime}:{})};
}
export async function publishAssociationHints(connectionId:string,site:string,rows:AssociationHint[]):Promise<void>{
 try{
  if(rows.length>MAX_ROWS)return;
  const now=Date.now(),unique=new Map<string,AssociationHint>();
  for(const value of rows){const v=hint(value,now);if(!v)continue;const id=[v.mac,v.apMac,v.wlanId,v.ssid].join('|');if(!unique.has(id)||unique.get(id)!.observedAt<v.observedAt)unique.set(id,v);}
  const json=JSON.stringify({version:1,connectionId,site,rows:Array.from(unique.values())});if(Buffer.byteLength(json)>MAX_BYTES)return;
  await redis.set(key(connectionId,site),json,'EX',60);
 }catch{/* The existing roaming worker must keep operating if the hint index fails. */}
}
export async function readAssociationHints(connectionId:string,site:string,mac:string):Promise<AssociationHint[]>{
 try{
  const json=await redis.get(key(connectionId,site));if(typeof json!=='string'||Buffer.byteLength(json)>MAX_BYTES)return [];
  const saved=JSON.parse(json);if(saved.version!==1||saved.connectionId!==connectionId||saved.site!==site||!Array.isArray(saved.rows)||saved.rows.length>MAX_ROWS)return [];
  return saved.rows.flatMap((value:unknown)=>{const v=hint(value,Date.now());return v&&v.mac===normalizeMac(mac)?[v]:[];}).sort((a:AssociationHint,b:AssociationHint)=>(a.uptime??Infinity)-(b.uptime??Infinity));
 }catch{return [];}
}
