import {randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {CampaignHotspotError,normalizeMac,validMac} from './campaign-hotspot-policy';
import {cidrContains} from './capport-identity';
import {readSessionPolicyConfig,sessionPolicyKey,workSessionDeadline} from './campaign-session-policy';

/**
 * MikroTik Hotspot as the enforcement point (gateway model). The router both
 * grants and blocks, so its own host/active tables are the only evidence needed:
 * no controller reads and no AP SSH.
 *
 * HOTSPOT_GATEWAY_NETWORKS="192.168.16.0/21=hs-guest=TEST-HOTSPOT;192.168.8.0/22=hs-meeting=WIFI PHÒNG HỌP"
 */
type Env=Record<string,string|undefined>;
export interface GatewayNetwork {cidr:string;server:string;ssid:string}
const failure=(message:string,status:number)=>new CampaignHotspotError(message,status);

export function gatewayNetworks(env:Env=process.env):GatewayNetwork[] {
 return (env.HOTSPOT_GATEWAY_NETWORKS??'').split(';').map(v=>v.trim()).filter(Boolean).flatMap(entry=>{
  const [cidr,server,...ssid]=entry.split('=').map(v=>v.trim());
  return cidr&&server&&ssid.length&&/^[\w.-]{1,64}$/.test(server)?[{cidr,server,ssid:ssid.join('=')}]:[];
 });
}
export function gatewayForIp(ip:string|null|undefined,env:Env=process.env):GatewayNetwork|null {
 if(!ip||isIP(ip)!==4)return null;
 for(const network of gatewayNetworks(env)){try{if(cidrContains(network.cidr,ip))return network;}catch{/* malformed entry never matches */}}
 return null;
}
export function isGatewaySsid(ssid:string|null|undefined,env:Env=process.env):boolean {
 const value=ssid?.trim();return !!value&&gatewayNetworks(env).some(n=>n.ssid===value);
}

interface Router {rawRequest(path:string,method:'GET'|'POST'|'PUT'|'PATCH'|'DELETE',body?:unknown):Promise<unknown>}
let routerOverride:(()=>Promise<Router>)|undefined;
/** Test hook. */
export function setHotspotRouterForTests(factory?:()=>Promise<Router>):void{routerOverride=factory;}
export async function hotspotRouter():Promise<Router>{return router();}
async function router():Promise<Router>{
 if(routerOverride)return routerOverride();
 const [{prisma},{decryptCredentials},{MikrotikClient}]=await Promise.all([import('@/lib/prisma'),import('./secrets'),import('@/lib/mikrotik')]);
 // Pin the enforcement router explicitly: the "default" MikroTik connection is an admin
 // toggle and was switched to a switch twice (12/11, 24/11), which broke every login.
 const pinned=(process.env.HOTSPOT_GATEWAY_ROUTER??'').trim().replace(/\/+$/,'');
 const routers=pinned
  ?(await prisma.networkConnection.findMany({where:{provider:'MIKROTIK'}})).filter(r=>r.baseUrl.trim().replace(/\/+$/,'')===pinned)
  :await prisma.networkConnection.findMany({where:{provider:'MIKROTIK',isDefault:true}});
 if(routers.length!==1)throw failure('Chưa cấu hình router hotspot.',503);
 const row=routers[0],config=(row.config??{}) as Record<string,unknown>,credentials=decryptCredentials(row.encryptedCredentials);
 return new MikrotikClient({host:row.baseUrl,username:row.username||'',password:credentials.password||'',timeoutMs:5000,allowInsecure:config.allowInsecure===true});
}
const records=(value:unknown):Record<string,unknown>[]=>Array.isArray(value)?value.filter((r):r is Record<string,unknown>=>!!r&&typeof r==='object'):[];
const query=(path:string,filter:Record<string,string>)=>`${path}?${new URLSearchParams(filter).toString()}`;

/** The router saw this IP behind its hotspot interface: the MAC comes from the router, never the URL. */
export async function resolveHotspotHost(ip:string,network:GatewayNetwork):Promise<string>{
 const client=await router();
 let hosts:Record<string,unknown>[];
 try{hosts=records(await client.rawRequest(query('/ip/hotspot/host',{address:ip}),'GET')).filter(h=>h.server===network.server&&h.address===ip);}
 catch{throw failure('Chưa đọc được kết nối từ router. Vui lòng thử lại.',503);}
 if(hosts.length!==1)throw failure('Chưa nhận diện được thiết bị trên WiFi này. Hãy giữ kết nối rồi thử lại.',409);
 const mac=normalizeMac(String(hosts[0]['mac-address']??''));
 if(!validMac(mac))throw failure('Địa chỉ thiết bị không hợp lệ.',409);
 return mac;
}

export interface HotspotSession {mac:string;address:string;server:string;secondsLeft?:number}
const durationSeconds=(value:unknown):number|undefined=>{
 if(typeof value!=='string'||!value)return undefined;
 const units:Record<string,number>={w:604800,d:86400,h:3600,m:60,s:1};let total=0,matched=false;
 for(const [,n,u] of value.matchAll(/(\d+)([wdhms])/g)){total+=Number(n)*units[u];matched=true;}
 return matched?total:undefined;
};
export async function readHotspotSession(ip:string,network:GatewayNetwork):Promise<HotspotSession|null>{
 const rows=records(await (await router()).rawRequest(query('/ip/hotspot/active',{address:ip}),'GET')).filter(r=>r.server===network.server&&r.address===ip);
 if(rows.length!==1)return null;
 return {mac:normalizeMac(String(rows[0]['mac-address']??'')),address:ip,server:network.server,secondsLeft:durationSeconds(rows[0]['session-time-left'])};
}

/** Exempt devices use ip-binding bypass: no active session, but they are not captive. */
export async function isHotspotHostBypassed(ip:string,network:GatewayNetwork):Promise<boolean>{
 const rows=records(await (await router()).rawRequest(query('/ip/hotspot/host',{address:ip}),'GET')).filter(h=>h.server===network.server&&h.address===ip);
 return rows.length===1&&(rows[0].bypassed===true||rows[0].bypassed==='true');
}
const userName=(mac:string)=>normalizeMac(mac).toUpperCase();
/** Remove the active session, user and any cookie for this MAC. Idempotent. */
export async function revokeHotspotGuest(mac:string,client?:Router):Promise<void>{
 const c=client??await router(),name=userName(mac);
 for(const [path,filter] of [['/ip/hotspot/active',{'mac-address':name}],['/ip/hotspot/cookie',{'mac-address':name}],['/ip/hotspot/user',{name}]] as const){
  for(const row of records(await c.rawRequest(query(path,filter),'GET')))if(typeof row['.id']==='string')await c.rawRequest(`${path}/${encodeURIComponent(row['.id'])}`,'DELETE');
 }
}

/** Grant access on the router and read it back from the router's own active table. */
export async function loginHotspotGuest(input:{mac:string;ip:string;network:GatewayNetwork;minutes:number}):Promise<void>{
 const mac=normalizeMac(input.mac);
 if(!validMac(mac)||!Number.isInteger(input.minutes)||input.minutes<1)throw failure('Thông tin cấp quyền không hợp lệ.',400);
 const client=await router(),name=userName(mac),password=randomBytes(18).toString('base64url');
 try{
  // Fresh user per login: counters restart and a stale password is never reusable.
  await revokeHotspotGuest(mac,client);
  await client.rawRequest('/ip/hotspot/user','PUT',{name,password,'mac-address':name,server:input.network.server,profile:'wmk-guest','limit-uptime':`${input.minutes}m`,comment:'WMK portal grant'});
  await client.rawRequest('/ip/hotspot/active/login','POST',{user:name,password,'mac-address':name,ip:input.ip});
 }catch{throw failure('Router chưa cấp được quyền truy cập. Vui lòng thử lại.',503);}
 const session=await readHotspotSession(input.ip,input.network).catch(()=>null);
 if(!session||session.mac!==mac)throw failure('Router chưa xác nhận quyền truy cập. Vui lòng thử lại.',503);
}

/**
 * Wall-clock deadline of a grant made at `authorizedAt`, matching the UniFi path
 * (campaign-sessions.ts authorizeTimedGuest):
 * - "Phiên làm việc" ON: access lasts until the next work Reset (13:30 + per-device
 *   offset, or 00:59) or campaign end. The "Thời hạn phiên" minutes do NOT apply.
 * - OFF: campaign end or authorizedAt + session minutes.
 * - Meeting campaigns: until the meeting ends (the UniFi path renewed up to that).
 */
export function gatewaySessionDeadline(input:{campaignId:string;campaignEnd:number;mac:string;authorizedAt:number},policyValue:unknown):number{
 const policy=readSessionPolicyConfig(policyValue);
 if(input.campaignId.startsWith('meeting_'))return input.campaignEnd;
 const expiresAt=policy.workSessionEnabled?input.campaignEnd:Math.min(input.campaignEnd,input.authorizedAt+policy.sessionMinutes*60000);
 return workSessionDeadline({authorizedAt:input.authorizedAt,expiresAt,mac:normalizeMac(input.mac)},policy);
}
/** `expiresAt` is the exact wall-clock deadline (ledger); `minutes` rounds up for the
 * router's limit-uptime, so a login just before a Reset boundary still gets access
 * until the boundary instead of a zero-minute refusal. */
export async function gatewayGrantWindow(campaign:{id:string;endTime:Date|string},mac:string,now=Date.now()):Promise<{minutes:number;expiresAt:number}>{
 const {prisma}=await import('@/lib/prisma');
 const policyValue=campaign.id.startsWith('meeting_')?null:(await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(campaign.id)}}))?.value;
 const deadline=gatewaySessionDeadline({campaignId:campaign.id,campaignEnd:new Date(campaign.endTime).getTime(),mac,authorizedAt:now},policyValue);
 if(new Date(campaign.endTime).getTime()<=now||deadline<=now)throw failure('Phiên WiFi đã hết thời hạn của chiến dịch.',403);
 return {minutes:Math.max(1,Math.ceil((deadline-now)/60000)),expiresAt:deadline};
}
