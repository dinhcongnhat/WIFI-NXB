import {EventEmitter} from 'node:events';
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
export interface ManagedApConnection {connectionId:string;site:string;apMac:string;host:string;username:string;password:string;requirePinned?:boolean;assertLease?:()=>Promise<void>;deadlineMs?:number}
export interface ApGuestPurge extends ManagedApConnection {mac:string}
export function guestMacDeleteInput(mac:string):string{return `del guest_authorized_mac ${canonicalDeviceMac(mac)}\n`;}
/** Authenticated AP identity and pinned SSH host key precede all managed AP operations. */
async function withManagedAp<T>(input:ManagedApConnection,work:(run:(command:string,stdin?:string)=>Promise<string>,identity:string)=>Promise<T>,identityCommand:'mca-cli-op info'|'mca-dump'='mca-cli-op info'):Promise<T>{
 const apMac=canonicalDeviceMac(input.apMac);
 if(input.deadlineMs!==undefined&&(!Number.isInteger(input.deadlineMs)||input.deadlineMs<500||input.deadlineMs>15000))throw Error('Invalid AP observation deadline');
 if(isIP(input.host)!==4||!(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(input.host))||![input.connectionId,input.site].every(v=>/^[a-zA-Z\d_-]{1,100}$/.test(v))||!input.username||!input.password)throw Error('Invalid managed AP connection');
 const key=`unifi:ap-host:${input.connectionId}:${input.site}:${apMac}`;const stored=await prisma.systemSetting.findUnique({where:{key}});const expected=(stored?.value as {sha256?:unknown}|undefined)?.sha256;
 if(stored&&(typeof expected!=='string'||!/^[a-f\d]{64}$/.test(expected)))throw Error('Invalid AP SSH host identity');
 if(input.requirePinned&&!stored)throw Error('Managed AP requires an existing SSH host identity');
 const connection=new Client();let fingerprint='',expired=false;
 const run=(command:string,stdin='')=>new Promise<string>((resolve,reject)=>{
  if(expired){reject(Error('AP observation deadline exceeded'));return;}
  const timer=setTimeout(()=>{connection.destroy();reject(Error('AP cache operation timed out'));},5000);
  connection.exec(command,(error,channel)=>{
   if(error){clearTimeout(timer);reject(Error('AP cache command unavailable'));return;}
   let output='';channel.on('data',(chunk:Buffer)=>{output+=chunk.toString();if(output.length>2*1024*1024){connection.destroy();clearTimeout(timer);reject(Error('AP response too large'));}});channel.stderr.on('data',()=>{});
   channel.on('error',()=>{clearTimeout(timer);reject(Error('AP cache command failed'));});channel.on('close',(code:number)=>{clearTimeout(timer);if(code===0)resolve(output);else reject(Error('AP cache command refused'));});channel.end(stdin);
  });
 });
 const perform=async()=>{
  await new Promise<void>((resolve,reject)=>{connection.once('ready',resolve);connection.on('error',()=>reject(Error('Cannot authenticate managed AP')));connection.connect({host:input.host,port:22,username:input.username,password:input.password,readyTimeout:5000,hostHash:'sha256',hostVerifier:(hash:string)=>{fingerprint=hash;return !expected||hash===expected;}});});
  const info=await run(identityCommand);const actual=identityCommand==='mca-dump'?String(JSON.parse(info)?.mac||'').toLowerCase():/MAC(?: Address)?:\s*([a-f\d:]{17})/i.exec(info)?.[1]?.toLowerCase();if(actual!==apMac||!/^[a-f\d]{64}$/.test(fingerprint))throw Error('Managed AP identity mismatch');
  if(!stored){
   try{await prisma.systemSetting.create({data:{key,value:{version:1,sha256:fingerprint}}});}catch{const concurrent=await prisma.systemSetting.findUnique({where:{key}});if((concurrent?.value as {sha256?:unknown}|undefined)?.sha256!==fingerprint)throw Error('AP SSH identity changed');}
  }
  return await work(run,info);
 };
 let deadline:ReturnType<typeof setTimeout>|undefined;
 try{
  if(input.deadlineMs===undefined)return await perform();
  return await Promise.race([perform(),new Promise<never>((_,reject)=>{deadline=setTimeout(()=>{expired=true;reject(Error('AP observation deadline exceeded'));connection.destroy();},input.deadlineMs);})]);
 }finally{if(deadline)clearTimeout(deadline);connection.end();}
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
 return withManagedAp(input,async(run,identity)=>{
  const snapshot=JSON.parse(identity);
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
    if(fields.get('state')!=='ENABLED'||fields.get('bss[0]')!==name||normalizeMac(fields.get('bssid[0]'))!==normalizeMac(vap.bssid)||normalizeSsid(fields.get('ssid[0]'))!==normalizeSsid(vap.essid))throw Error('Guest control socket does not match AP evidence');
    if(normalizeMac(proof.split(/\r?\n/)[0])===target&&/^flags=.*\[AUTH\].*\[ASSOC\]/m.test(proof))vap.sta_table=matches;
   }
  }};
  const [forwarding]=await Promise.all([run('ipset list guest_authorized_mac'),attest()]);
  const guestAuthorizedMacs=parseGuestAuthorizedMacs(forwarding);
  return {...snapshot,guestAuthorizedMacs};
 },'mca-dump');
}
/** Bounded discovery independent of Controller informs; stale mca rows need hostapd proof. */
export async function readManagedApRoamingStations(input:ManagedApConnection&{controllerVaps:unknown;collectAssociationHints?:(hints:AssociationHint[])=>void}):Promise<Record<string,any>[]>{
 return withManagedAp({...input,requirePinned:true},async(run,identity)=>{
  const snapshot=JSON.parse(identity);if(!Array.isArray(snapshot.vap_table))throw Error('Invalid AP station evidence');
  const members=parseGuestAuthorizedMacs(await run('ipset list guest_authorized_mac'));
  // Reuse this authenticated snapshot for discovery of ALL guest MACs. These are
  // hints only; the request must subsequently attest its exact MAC on hostapd.
  input.collectAssociationHints?.(snapshot.vap_table.flatMap((vap:Record<string,any>)=>{
   const wlanId=mappedGuestWlan(vap,input.controllerVaps);if(!wlanId||vap.up!==true||vap.state!=='RUN'||!Array.isArray(vap.sta_table))return [];
   return vap.sta_table.filter((s:Record<string,any>)=>validMac(normalizeMac(s.mac))).map((s:Record<string,any>)=>({mac:normalizeMac(s.mac),apMac:input.apMac,ssid:normalizeSsid(vap.essid),wlanId,observedAt:Date.now(),...(Number.isFinite(s.uptime)?{uptime:s.uptime}:{})}));
  }));
  const result:Record<string,any>[]=[];let probes=0;
  for(const vap of snapshot.vap_table){
   const wlanId=mappedGuestWlan(vap,input.controllerVaps),name=vap.name;
   if(!wlanId||vap.up!==true||vap.state!=='RUN'||!validMac(normalizeMac(vap.bssid))||typeof name!=='string'||!/^(?:rai?|ath|wlan|wifi)[a-zA-Z0-9_.-]{1,12}$/.test(name)||!Array.isArray(vap.sta_table))continue;
   const rows=vap.sta_table.filter((s:Record<string,any>)=>validMac(normalizeMac(s.mac))).sort((a:Record<string,any>,b:Record<string,any>)=>(a.uptime??0)-(b.uptime??0));
   if(!rows.length)continue;
   const status=await run(`/usr/sbin/hostapd_cli -i ${name} status`);
   const fields=new Map(status.trim().split(/\r?\n/).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)] as const;}));
   if(fields.get('state')!=='ENABLED'||fields.get('bss[0]')!==name||normalizeMac(fields.get('bssid[0]'))!==normalizeMac(vap.bssid)||normalizeSsid(fields.get('ssid[0]'))!==normalizeSsid(vap.essid))continue;
   for(const station of rows){
    if(probes>=12)break;probes++;
    let mac:string;try{mac=canonicalDeviceMac(station.mac);}catch{continue;}
    const proof=await run(`/usr/sbin/hostapd_cli -i ${name} sta ${mac}`);
    if(normalizeMac(proof.split(/\r?\n/)[0])!==mac||!/^flags=.*\[AUTH\].*\[ASSOC\]/m.test(proof))continue;
    result.push({mac,ap_mac:input.apMac,essid:vap.essid,wlanconf_id:wlanId,ip:station.ip,is_wired:false,is_guest:true,authorized:station.authorized===true&&members.includes(mac),apControlVerified:true});
   }
  }
  return result;
 },'mca-dump');
}
export async function purgeApGuestMac(input:ApGuestPurge):Promise<void>{
 const mac=canonicalDeviceMac(input.mac);
 await withManagedAp(input,async run=>{
  await input.assertLease?.();await run('ipset -exist restore',guestMacDeleteInput(mac));const remaining=await run('ipset list guest_authorized_mac');
  if(!remaining.includes('Name: guest_authorized_mac')||remaining.toLowerCase().split(/\s+/).includes(mac))throw Error('AP still retains guest authorization');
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
  if(fields.get('state')!=='ENABLED'||fields.get('bss[0]')!==name||normalizeMac(fields.get('bssid[0]'))!==normalizeMac(vap.bssid)||normalizeSsid(fields.get('ssid[0]'))!==normalizeSsid(input.ssid))throw Error('Guest control socket does not match AP evidence');
  await input.assertLease?.();
  if((await run(`/usr/sbin/hostapd_cli -i ${name} deauthenticate ${mac}`)).trim()!=='OK')throw Error('AP refused guest disconnect');
  return 'disconnected';
 },'mca-dump');
}
