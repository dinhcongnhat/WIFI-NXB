import {registerSharedCacheReset} from './shared-cache-registry';
import {EventEmitter} from 'node:events';
import {fairApProbeCursor} from './ap-observer-fairness';
import {acquireApWork,type ApWorkPriority,type ApWorkMode} from './ap-work-scheduler';
import type {Duplex,Readable} from 'node:stream';
import {isIP} from 'node:net';
import {prisma} from '@/lib/prisma';
import {canonicalDeviceMac} from './unifi-exempt-policy';
import {normalizeMac,normalizeSsid,validMac} from './campaign-hotspot-policy';
import {matchesGuestVap,mappedGuestWlan} from './unifi-vap-identity';
import type {AssociationHint} from './unifi-association-hints';
interface Channel extends Duplex {stderr:Readable}
interface Ssh extends EventEmitter {connect(options:Record<string,unknown>):void;exec(command:string,callback:(error:Error|undefined,stream:Channel)=>void):void;end():void;destroy():void}
const {Client}=require('ssh2') as {Client:new()=>Ssh};
/** `requirePinned` defaults to true: AP credentials are only ever sent to an already pinned host key. */
export interface ManagedApConnection {connectionId:string;site:string;apMac:string;host:string;username:string;password:string;requirePinned?:boolean;assertLease?:()=>Promise<void>;deadlineMs?:number;priority?:ApWorkPriority;mode?:ApWorkMode}
export interface ApGuestPurge extends ManagedApConnection {mac:string}
export function guestMacDeleteInput(mac:string):string{return `del guest_authorized_mac ${canonicalDeviceMac(mac)}\n`;}
/** hostapd printf-encodes non-ASCII SSID bytes; decode before comparing UTF-8 names. */
export function decodeHostapdSsid(value:string|undefined):string {
 if(value===undefined)return '';
 const bytes:number[]=[];
 for(let i=0;i<value.length;){
  if(value[i]!=='\\'){
   const point=value.codePointAt(i)!;const text=String.fromCodePoint(point);
   bytes.push(...Buffer.from(text,'utf8'));i+=text.length;continue;
  }
  const next=value[i+1];
  if(next==='x'&&/^[a-f\d]{2}$/i.test(value.slice(i+2,i+4))){bytes.push(parseInt(value.slice(i+2,i+4),16));i+=4;continue;}
  const escaped:Record<string,number>={'\\':92,'"':34,n:10,r:13,t:9,e:27};
  if(next===undefined||escaped[next]===undefined)throw Error('Invalid hostapd SSID encoding');
  bytes.push(escaped[next]);i+=2;
 }
 return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(bytes));
}
/** The AP's mcad answers mca-dump serially (~0.17 s each), capping a single AP
 * at ~6 evidence reads/s however many SSH sessions run (measured 16/11/2026).
 * Concurrent READ operations on the same pinned AP therefore share one dump for
 * a short window. Each operation still authenticates its own pinned SSH session
 * and reads its per-station proof (hostapd_cli, ipset) fresh. Writes never share.
 * UNIFI_AP_MCA_DUMP_SHARE_MS=0 disables sharing. */
type HostKeyFamily='ed25519'|'rsa'|'ecdsa';
const HOST_KEY_ALGORITHMS:Record<HostKeyFamily,string[]>={
 ed25519:['ssh-ed25519'],
 rsa:['rsa-sha2-512','rsa-sha2-256','ssh-rsa'],
 ecdsa:['ecdsa-sha2-nistp256','ecdsa-sha2-nistp384','ecdsa-sha2-nistp521'],
};
const HOST_KEY_FAMILIES:HostKeyFamily[]=['rsa','ecdsa','ed25519'];
const hostKeyFamilies=new Map<string,HostKeyFamily>();
const mcaDumps=new Map<string,{at:number;value:Promise<string>}>();
function mcaDumpShareMs():number{const v=Number(process.env.UNIFI_AP_MCA_DUMP_SHARE_MS);return Number.isInteger(v)&&v>=0&&v<=3000?v:1000;}
export function sharedMcaDump(key:string,load:()=>Promise<string>):Promise<string>{
 const window=mcaDumpShareMs();if(!window)return load();
 const current=mcaDumps.get(key);
 if(current&&Date.now()-current.at<window)return current.value;
 const entry={at:Date.now(),value:load()};mcaDumps.set(key,entry);
 entry.value.catch(()=>{if(mcaDumps.get(key)===entry)mcaDumps.delete(key);});
 return entry.value;
}
export function clearSharedMcaDumps():void{mcaDumps.clear();hostKeyFamilies.clear();}
registerSharedCacheReset(clearSharedMcaDumps);
/** Authenticated AP identity and pinned SSH host key precede all managed AP operations. */
async function performManagedAp<T>(input:ManagedApConnection,work:(run:(command:string,stdin?:string)=>Promise<string>,identity:string)=>Promise<T>,identityCommand:'mca-cli-op info'|'mca-dump'='mca-cli-op info'):Promise<T>{
 const apMac=canonicalDeviceMac(input.apMac);
 if(input.deadlineMs!==undefined&&(!Number.isInteger(input.deadlineMs)||input.deadlineMs<500||input.deadlineMs>15000))throw Error('Invalid AP observation deadline');
 if(isIP(input.host)!==4||!(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(input.host))||![input.connectionId,input.site].every(v=>/^[a-zA-Z\d_-]{1,100}$/.test(v))||!input.username||!input.password)throw Error('Invalid managed AP connection');
 const key=`unifi:ap-host:${input.connectionId}:${input.site}:${apMac}`;const stored=await prisma.systemSetting.findUnique({where:{key}});
 const storedValue=stored?.value as {sha256?:unknown;keyFamily?:unknown}|undefined;
 const expected=storedValue?.sha256;
 const storedFamily=typeof storedValue?.keyFamily==='string'&&(HOST_KEY_FAMILIES as string[]).includes(storedValue.keyFamily)?storedValue.keyFamily as HostKeyFamily:undefined;
 if(stored&&(typeof expected!=='string'||!/^[a-f\d]{64}$/.test(expected)))throw Error('Invalid AP SSH host identity');
 if(input.requirePinned!==false&&!stored)throw Error('Managed AP requires an existing SSH host identity');
 let activeConnection=null as Ssh|null,fingerprint='',expired=false,matchedFamily:HostKeyFamily|undefined;
 const run=(command:string,stdin='')=>new Promise<string>((resolve,reject)=>{
  const connection=activeConnection;
  if(expired||!connection){reject(Error('AP observation deadline exceeded'));return;}
  const timer=setTimeout(()=>{connection.destroy();reject(Error('AP cache operation timed out'));},5000);
  connection.exec(command,(error,channel)=>{
   if(error){clearTimeout(timer);reject(Error('AP cache command unavailable'));return;}
   let output='';channel.on('data',(chunk:Buffer)=>{output+=chunk.toString();if(output.length>2*1024*1024){connection.destroy();clearTimeout(timer);reject(Error('AP response too large'));}});channel.stderr.on('data',()=>{});
   channel.on('error',()=>{clearTimeout(timer);reject(Error('AP cache command failed'));});channel.on('close',(code:number)=>{clearTimeout(timer);if(code===0)resolve(output);else reject(Error('AP cache command refused'));});channel.end(stdin);
  });
 });
 const connectPinned=async()=>{
  const cacheKey=typeof expected==='string'?`${key}|${expected}`:'';
  const knownFamily=storedFamily??(cacheKey?hostKeyFamilies.get(cacheKey):undefined);
  const candidates:Array<HostKeyFamily|undefined>=!expected
   ?[undefined]
   :knownFamily
    ?[knownFamily,...HOST_KEY_FAMILIES.filter(f=>f!==knownFamily)]
    :[undefined,...HOST_KEY_FAMILIES];
  for(let i=0;i<candidates.length;i++){
   if(expired)throw Error('AP observation deadline exceeded');
   const family=candidates[i];
   const conn=new Client();
   activeConnection=conn;
   let keyMismatch=false;
   try{
    await new Promise<void>((resolve,reject)=>{
     conn.once('ready',resolve);
     conn.on('error',()=>reject(Error('Cannot authenticate managed AP')));
     conn.connect({
      host:input.host,port:22,username:input.username,password:input.password,readyTimeout:5000,hostHash:'sha256',
      ...(family?{algorithms:{serverHostKey:HOST_KEY_ALGORITHMS[family]}}:{}) ,
      hostVerifier:(hash:string)=>{
       fingerprint=hash;
       const ok=!expected||hash===expected;
       if(!ok)keyMismatch=true;
       return ok;
      },
     });
    });
    matchedFamily=family;
    return;
   }catch(err){
    conn.end();
    if(activeConnection===conn)activeConnection=null;
    if(!keyMismatch||expired||i===candidates.length-1)throw err;
   }
  }
 };
 const perform=async()=>{
  await connectPinned();
  const info=identityCommand==='mca-dump'&&input.mode==='read'&&typeof expected==='string'?await sharedMcaDump(`${key}|${expected}`,()=>run('mca-dump')):await run(identityCommand);const actual=identityCommand==='mca-dump'?String(JSON.parse(info)?.mac||'').toLowerCase():/MAC(?: Address)?:\s*([a-f\d:]{17})/i.exec(info)?.[1]?.toLowerCase();if(actual!==apMac||!/^[a-f\d]{64}$/.test(fingerprint))throw Error('Managed AP identity mismatch');
  if(!stored){
   try{await prisma.systemSetting.create({data:{key,value:{version:1,sha256:fingerprint,...(matchedFamily?{keyFamily:matchedFamily}:{})}}});}catch{const concurrent=await prisma.systemSetting.findUnique({where:{key}});if((concurrent?.value as {sha256?:unknown}|undefined)?.sha256!==fingerprint)throw Error('AP SSH identity changed');}
  }else if(typeof expected==='string'&&matchedFamily){
   hostKeyFamilies.set(`${key}|${expected}`,matchedFamily);
   if(storedFamily!==matchedFamily){
    try{await (prisma.systemSetting as {update?:(args:unknown)=>Promise<unknown>}).update?.({where:{key},data:{value:{...(storedValue&&typeof storedValue==='object'?storedValue:{}),version:1,sha256:expected,keyFamily:matchedFamily}}});}catch{/* best-effort pin metadata upgrade */}
   }
  }
  return await work(run,info);
 };
 let deadline:ReturnType<typeof setTimeout>|undefined;
 try{
  if(input.deadlineMs===undefined)return await perform();
  return await Promise.race([perform(),new Promise<never>((_,reject)=>{deadline=setTimeout(()=>{expired=true;reject(Error('AP observation deadline exceeded'));activeConnection?.destroy();},input.deadlineMs);})]);
 }finally{if(deadline)clearTimeout(deadline);(activeConnection as Ssh|null)?.end();}
}
/** Queue wait counts toward the observation deadline; no snapshot is shared across calls. */
async function withManagedAp<T>(input:ManagedApConnection,work:(run:(command:string,stdin?:string)=>Promise<string>,identity:string)=>Promise<T>,identityCommand:'mca-cli-op info'|'mca-dump'='mca-cli-op info'):Promise<T>{
 const started=Date.now(),budget=input.deadlineMs??15000;
 const release=await acquireApWork(`${input.connectionId}:${input.site}:${canonicalDeviceMac(input.apMac)}`,input.priority??'interactive',input.mode??'write',budget);
 try{const remaining=budget-(Date.now()-started);if(remaining<500)throw Error('AP observation deadline exceeded');return await performManagedAp({...input,deadlineMs:remaining},work,identityCommand);}finally{await release();}
}
/**
 * Operator-initiated onboarding (scripts/pin-ap-host-keys.ts): trust-on-first-use for one AP whose
 * host key is not pinned yet. Runtime and portal paths never pin; they require an existing pin.
 */
export async function pinManagedApHostKey(input:ManagedApConnection):Promise<void>{
 await withManagedAp({...input,requirePinned:false,mode:'write',priority:'background'},async()=>undefined);
}
/** U7 guest forwarding uses this MAC set; a station flag alone can be stale. */
export function parseGuestAuthorizedMacs(output:string):string[]{
 if(!/^Name: guest_authorized_mac\r?$/m.test(output)||!/^Type: hash:mac\r?$/m.test(output))throw Error('Unsupported AP guest enforcement evidence');
 const marker=/^Members:\r?$/m.exec(output);if(!marker)throw Error('Missing AP guest enforcement members');
 const rows=output.slice(marker.index+marker[0].length).trim().split(/\r?\n/).filter(Boolean);
 return Array.from(new Set(rows.map(row=>canonicalDeviceMac(row.trim()))));
}
/** Read-only, fresh station and forwarding evidence from this exact authenticated AP. */
export async function readManagedApSnapshot(input:ManagedApConnection&{stationMac?:string}):Promise<unknown>{
 const target=input.stationMac===undefined?undefined:canonicalDeviceMac(input.stationMac);
 return withManagedAp({...input,mode:'read'},async(run,identity)=>{
  const snapshot=JSON.parse(identity);
  for(const vap of Array.isArray(snapshot.vap_table)?snapshot.vap_table:[])for(const station of Array.isArray(vap.sta_table)?vap.sta_table:[]){delete station.apRxBytes;delete station.apTrafficObservedAt;}
  // mca-dump can retain a departed station. Portal authorization needs the live
  // control socket, and probes this client only (regardless of fleet size).
  const attest=async()=>{if(target){
   if(!Array.isArray(snapshot.vap_table))throw Error('Invalid AP station evidence');
   for(const vap of snapshot.vap_table){
    const matches=Array.isArray(vap.sta_table)?vap.sta_table.filter((s:Record<string,any>)=>normalizeMac(s.mac)===target):[];
    vap.sta_table=[];if(!matches.length)continue;
    const name=vap.name;if(typeof name!=='string'||!/^(?:rai?|ath|wlan|wifi)[a-zA-Z0-9_.-]{1,12}$/.test(name))throw Error('Invalid guest wireless interface');
    // Independent, read-only evidence shares this freshly authenticated SSH
    // session. None of it is cached or accepted before every check completes.
    const [status,proof]=await Promise.all([run(`/usr/sbin/hostapd_cli -i ${name} status`),run(`/usr/sbin/hostapd_cli -i ${name} sta ${target}`)]);
    const fields=new Map(status.trim().split(/\r?\n/).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)] as const;}));
    if(fields.get('state')!=='ENABLED'||fields.get('bss[0]')!==name||normalizeMac(fields.get('bssid[0]'))!==normalizeMac(vap.bssid)||normalizeSsid(decodeHostapdSsid(fields.get('ssid[0]')))!==normalizeSsid(vap.essid))throw Error('Guest control socket does not match AP evidence');
    if(normalizeMac(proof.split(/\r?\n/)[0])===target&&/^flags=.*\[AUTH\].*\[ASSOC\]/m.test(proof)){const rx=/^rx_bytes=(\d+)$/m.exec(proof)?.[1];vap.sta_table=matches.map((row:Record<string,any>)=>({...Object.fromEntries(Object.entries(row).filter(([key])=>!['apRxBytes','apTrafficObservedAt'].includes(key))),...(rx!==undefined&&Number.isSafeInteger(Number(rx))?{apRxBytes:Number(rx),apTrafficObservedAt:Date.now()}: {})}));}
   }
  }};
  const [forwarding]=await Promise.all([run('ipset list guest_authorized_mac'),attest()]);
  const guestAuthorizedMacs=parseGuestAuthorizedMacs(forwarding);
  return {...snapshot,guestAuthorizedMacs};
 },'mca-dump');
}
/** Bounded discovery independent of Controller informs; stale mca rows need hostapd proof. */
export async function readManagedApRoamingStations(input:ManagedApConnection&{controllerVaps:unknown;collectAssociationHints?:(hints:AssociationHint[])=>void}):Promise<Record<string,any>[]>{
 return withManagedAp({...input,requirePinned:true,mode:'read',priority:input.priority??'background'},async(run,identity)=>{
  const snapshot=JSON.parse(identity);if(!Array.isArray(snapshot.vap_table))throw Error('Invalid AP station evidence');
  const members=parseGuestAuthorizedMacs(await run('ipset list guest_authorized_mac'));
  // Reuse this authenticated snapshot for discovery of ALL guest MACs. These are
  // hints only; the request must subsequently attest its exact MAC on hostapd.
  input.collectAssociationHints?.(snapshot.vap_table.flatMap((vap:Record<string,any>)=>{
   const wlanId=mappedGuestWlan(vap,input.controllerVaps);if(!wlanId||vap.up!==true||vap.state!=='RUN'||!Array.isArray(vap.sta_table))return [];
   return vap.sta_table.filter((s:Record<string,any>)=>validMac(normalizeMac(s.mac))).map((s:Record<string,any>)=>({mac:normalizeMac(s.mac),apMac:input.apMac,ssid:normalizeSsid(vap.essid),wlanId,observedAt:Date.now(),...(Number.isFinite(s.uptime)?{uptime:s.uptime}:{})}));
  }));
  const result:Record<string,any>[]=[];let probes=0;
  const selected=new Set(fairApProbeCursor.take(`${input.connectionId}:${input.site}:${input.apMac}`,snapshot.vap_table.flatMap((vap:Record<string,any>)=>mappedGuestWlan(vap,input.controllerVaps)&&vap.up===true&&vap.state==='RUN'&&Array.isArray(vap.sta_table)?vap.sta_table.filter((s:Record<string,any>)=>validMac(normalizeMac(s.mac))).map((s:Record<string,any>)=>`${vap.name}|${normalizeMac(s.mac)}`):[]),12));
  for(const vap of snapshot.vap_table){
   const wlanId=mappedGuestWlan(vap,input.controllerVaps),name=vap.name;
   if(!wlanId||vap.up!==true||vap.state!=='RUN'||!validMac(normalizeMac(vap.bssid))||typeof name!=='string'||!/^(?:rai?|ath|wlan|wifi)[a-zA-Z0-9_.-]{1,12}$/.test(name)||!Array.isArray(vap.sta_table))continue;
   const rows=vap.sta_table.filter((s:Record<string,any>)=>validMac(normalizeMac(s.mac))).sort((a:Record<string,any>,b:Record<string,any>)=>(a.uptime??0)-(b.uptime??0));
   if(!rows.length||!rows.some((s:Record<string,any>)=>selected.has(`${name}|${normalizeMac(s.mac)}`)))continue;
   const status=await run(`/usr/sbin/hostapd_cli -i ${name} status`);
   const fields=new Map(status.trim().split(/\r?\n/).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)] as const;}));
   if(fields.get('state')!=='ENABLED'||fields.get('bss[0]')!==name||normalizeMac(fields.get('bssid[0]'))!==normalizeMac(vap.bssid)||normalizeSsid(decodeHostapdSsid(fields.get('ssid[0]')))!==normalizeSsid(vap.essid))continue;
   for(const station of rows){
    if(!selected.has(`${name}|${normalizeMac(station.mac)}`))continue;
    if(probes>=12)break;probes++;
    let mac:string;try{mac=canonicalDeviceMac(station.mac);}catch{continue;}
    const proof=await run(`/usr/sbin/hostapd_cli -i ${name} sta ${mac}`);
    if(normalizeMac(proof.split(/\r?\n/)[0])!==mac||!/^flags=.*\[AUTH\].*\[ASSOC\]/m.test(proof))continue;
    result.push({mac,ap_mac:input.apMac,essid:vap.essid,wlanconf_id:wlanId,ip:station.ip,is_wired:false,is_guest:true,authorized:station.authorized===true&&members.includes(mac),apControlVerified:true,...(()=>{const rx=/^rx_bytes=(\d+)$/m.exec(proof)?.[1];return rx!==undefined&&Number.isSafeInteger(Number(rx))?{apRxBytes:Number(rx),apTrafficObservedAt:Date.now()}:{};})()});
   }
  }
  return result;
 },'mca-dump');
}
/** `ipset list -n` output: one set name per line. */
export function hasGuestAuthorizedSet(names:string):boolean{return names.split(/\r?\n/).map(name=>name.trim()).includes('guest_authorized_mac');}
export async function purgeApGuestMac(input:ApGuestPurge):Promise<void>{
 const mac=canonicalDeviceMac(input.mac);
 await withManagedAp(input,async run=>{
  // An AP without any guest VAP has no forwarding set, so it cannot grant this MAC.
  if(!hasGuestAuthorizedSet(await run('ipset list -n')))return;
  await input.assertLease?.();await run('ipset -exist restore',guestMacDeleteInput(mac));const remaining=await run('ipset list guest_authorized_mac');
  if(!remaining.includes('Name: guest_authorized_mac')||remaining.toLowerCase().split(/\s+/).includes(mac))throw Error('AP still retains guest authorization');
 });
}
/** 5 GHz global operating class for a 20 MHz channel (IEEE 802.11 Annex E). */
export function operatingClass5Ghz(channel:number):number{return channel<=48?115:channel<=64?118:channel<=144?121:124;}
/** 802.11v BSS Transition Management request. A suggestion only: no
 * disassociation-imminent bit, so the client measures the candidate and stays
 * if it is not better. Used to balance a crowded room AP; never disconnects. */
export async function requestApBssTransition(input:ManagedApConnection&{vapName:string;mac:string;target:{bssid:string;channel:number}}):Promise<boolean>{
 const mac=canonicalDeviceMac(input.mac),bssid=normalizeMac(input.target.bssid),channel=input.target.channel;
 if(!/^(?:rai?|ath|wlan|wifi)[a-zA-Z0-9_.-]{1,12}$/.test(input.vapName)||!validMac(bssid)||!Number.isInteger(channel)||channel<36||channel>177)throw Error('Invalid BSS transition request');
 return withManagedAp({...input,requirePinned:true,mode:'write',priority:'background',deadlineMs:input.deadlineMs??5000},async run=>{
  const out=await run(`/usr/sbin/hostapd_cli -i ${input.vapName} bss_tm_req ${mac} pref=1 abridged=1 valid_int=200 neighbor=${bssid},0x00000000,${operatingClass5Ghz(channel)},${channel},9`);
  return /^OK\s*$/m.test(out);
 });
}
/** Controller may forget a revoked guest before its radio association disappears. */
export async function disconnectApGuest(input:ApGuestPurge&{wlanId:string;ssid:string;controllerVaps:Record<string,any>[]}):Promise<'disconnected'|'offline'|'skipped'>{
 const mac=canonicalDeviceMac(input.mac);
 return withManagedAp(input,async(run,identity)=>{
  const snapshot=JSON.parse(identity);if(!Array.isArray(snapshot.vap_table))throw Error('Invalid AP station evidence');
  const found=snapshot.vap_table.flatMap((vap:Record<string,any>)=>Array.isArray(vap.sta_table)?vap.sta_table.filter((sta:Record<string,any>)=>normalizeMac(sta.mac)===mac).map((sta:Record<string,any>)=>({vap,sta})):[]);
  if(!found.length)return 'offline';if(found.length!==1)throw Error('Ambiguous AP station evidence');
  const {vap,sta}=found[0];
  if(!matchesGuestVap(vap,input.wlanId,input.controllerVaps)||normalizeSsid(vap.essid)!==normalizeSsid(input.ssid)||vap.up!==true||vap.state!=='RUN')return 'skipped';
  // The station flag can lag revocation; the forwarding set is enforcement evidence.
  if(parseGuestAuthorizedMacs(await run('ipset list guest_authorized_mac')).includes(mac))throw Error('Guest revocation is not confirmed on AP');
  if(!validMac(normalizeMac(vap.bssid)))throw Error('Missing guest BSSID evidence');
  const name=vap.name;if(typeof name!=='string'||!/^(?:rai?|ath|wlan|wifi)[a-zA-Z0-9_.-]{1,12}$/.test(name))throw Error('Invalid guest wireless interface');
  const status=await run(`/usr/sbin/hostapd_cli -i ${name} status`);
  const fields=new Map(status.trim().split(/\r?\n/).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)] as const;}));
  if(fields.get('state')!=='ENABLED'||fields.get('bss[0]')!==name||normalizeMac(fields.get('bssid[0]'))!==normalizeMac(vap.bssid)||normalizeSsid(decodeHostapdSsid(fields.get('ssid[0]')))!==normalizeSsid(input.ssid))throw Error('Guest control socket does not match AP evidence');
  await input.assertLease?.();
  if((await run(`/usr/sbin/hostapd_cli -i ${name} deauthenticate ${mac}`)).trim()!=='OK')throw Error('AP refused guest disconnect');
  return 'disconnected';
 },'mca-dump');
}

/** Bulk read-only attendance proof; no grant, cache mutation or per-client SSH fan-out. */
/** `gateway`: the room SSID is gated by MikroTik Hotspot, so there is no UniFi guest VAP or guest ipset; presence is hostapd AUTH/ASSOC only. */
export async function readManagedApAttendanceStations(input:ManagedApConnection&{ssid:string;controllerVaps:unknown;gateway?:boolean}):Promise<Record<string,any>[]> {
 return withManagedAp({...input,requirePinned:true,mode:'read',priority:'background'},async(run,identity)=>{
  const snapshot=JSON.parse(identity);
  if(!Array.isArray(snapshot.vap_table))throw Error('Incomplete attendance AP snapshot');
  const vaps=snapshot.vap_table.filter((v:Record<string,any>)=>normalizeSsid(v.essid)===normalizeSsid(input.ssid)&&v.up===true&&v.state==='RUN'&&mappedGuestWlan(v,input.controllerVaps,input.gateway===true));
  if(!vaps.length)throw Error('Attendance room VAP unavailable');
  const members=input.gateway?[]:parseGuestAuthorizedMacs(await run('ipset list guest_authorized_mac'));
  const result:Record<string,any>[]=[];
  for(const vap of vaps){
   const name=vap.name;
   if(typeof name!=='string'||!/^(?:rai?|ath|wlan|wifi)[a-zA-Z0-9_.-]{1,12}$/.test(name))throw Error('Invalid attendance interface');
   const status=await run(`/usr/sbin/hostapd_cli -i ${name} status`);
   const fields=new Map(status.trim().split(/\r?\n/).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)] as const;}));
   if(fields.get('state')!=='ENABLED'||fields.get('bss[0]')!==name||normalizeMac(fields.get('bssid[0]'))!==normalizeMac(vap.bssid)||normalizeSsid(decodeHostapdSsid(fields.get('ssid[0]')))!==normalizeSsid(input.ssid))throw Error('Attendance control socket mismatch');
   const all=await run(`/usr/sbin/hostapd_cli -i ${name} all_sta`);
   if(/FAIL|UNKNOWN COMMAND/i.test(all))throw Error('Attendance station enumeration unavailable');
   const blocks=all.split(/(?=^[a-f\d]{2}(?::[a-f\d]{2}){5}\r?$)/mi).filter(block=>block.trim());
   for(const block of blocks){
    const mac=normalizeMac(block.split(/\r?\n/)[0]);
    if(!validMac(mac)||!/^flags=.*\[AUTH\].*\[ASSOC\]/m.test(block))continue;
    const station=(vap.sta_table||[]).find((s:Record<string,any>)=>normalizeMac(s.mac)===mac);
    const rawHostapdSignal=/^signal=(-?\d+)/m.exec(block)?.[1];
    const hostapdSignal=rawHostapdSignal===undefined?NaN:Number(rawHostapdSignal);
    const mcaSignal=typeof station?.signal==='number'&&Number.isFinite(station.signal)&&station.signal<0?station.signal:undefined;
    const resolvedSignal=Number.isFinite(hostapdSignal)&&hostapdSignal<0?hostapdSignal:mcaSignal;
    result.push({mac,ap_mac:input.apMac,essid:input.ssid,ip:station?.ip,is_wired:false,is_guest:!input.gateway,authorized:input.gateway?true:members.includes(mac),signal:resolvedSignal,apControlVerified:true});
   }
  }
  return result;
 },'mca-dump');
}
