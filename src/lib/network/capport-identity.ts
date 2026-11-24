import {createHash,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';
import {normalizeMac,validMac} from './campaign-hotspot-policy';
export const CAPPORT_ORIGIN='https://wifi.nxbctqg.net';
export type CapportEnvironment=Record<string,string|undefined>;
const unavailable=()=>new Error('CAPPORT unavailable');
const ipv4Number=(ip:string)=>ip.split('.').reduce((n,v)=>n*256+Number(v),0);
function privateIp(ip:string):boolean{return isIP(ip)===4&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);}
export function cidrContains(cidr:string,ip:string):boolean{
 const [network,bits,...extra]=cidr.split('/');const prefix=Number(bits);
 if(extra.length||!privateIp(network)||bits===undefined||!/^\d+$/.test(bits)||prefix<8||prefix>32)throw unavailable();
 const size=2**(32-prefix),start=ipv4Number(network);
 if(start%size!==0)throw unavailable();
 return Math.floor(ipv4Number(ip)/size)===Math.floor(start/size);
}
/** The dedicated proxy seals peer, TLS and external authority; a frontend relay may rewrite its internal Host. */
export function resolveCapportSource(request:Request,env:CapportEnvironment=process.env):string{
 if(env.CAPPORT_ENABLED!=='true'||env.CAPPORT_SOURCE_PRESERVED!=='true')throw unavailable();
 const secret=env.CAPPORT_PROXY_TOKEN??'',provided=request.headers.get('x-capport-proxy-token')??'';
 if(Buffer.byteLength(secret)<32||Buffer.byteLength(secret)>512||Buffer.byteLength(provided)>512||!timingSafeEqual(createHash('sha256').update(secret).digest(),createHash('sha256').update(provided).digest()))throw unavailable();
 if(request.headers.get('x-capport-proto')!=='https'||request.headers.get('x-capport-authority')!==new URL(CAPPORT_ORIGIN).host)throw unavailable();
 const source=request.headers.get('x-capport-client-ip')??'';
 if(!privateIp(source))throw unavailable();
 const cidrs=(env.CAPPORT_CLIENT_CIDRS??'').split(',').map(v=>v.trim()).filter(Boolean);
 const excluded=(env.CAPPORT_INFRASTRUCTURE_IPS??'').split(',').map(v=>v.trim()).filter(Boolean);
 if(!cidrs.length||!excluded.length||excluded.some(ip=>isIP(ip)!==4)||excluded.includes(source))throw unavailable();
 // Evaluate every configured CIDR so malformed trailing configuration cannot be ignored.
 if(!cidrs.map(cidr=>cidrContains(cidr,source)).some(Boolean))throw unavailable();
 return source;
}
export function uniqueCapportStation(stations:Record<string,unknown>[],source:string,now=Date.now()):Record<string,unknown>{
 const matches=stations.filter(s=>s.ip===source);
 if(matches.length!==1)throw unavailable();
 const station=matches[0],mac=normalizeMac(station.mac),seen=station.last_seen;
 if(!validMac(mac)||(parseInt(mac.slice(0,2),16)&1)!==0||stations.filter(s=>normalizeMac(s.mac)===mac).length!==1||station.is_wired!==false||typeof seen!=='number'||!Number.isFinite(seen)||seen*1000>now+5000||seen*1000<now-120000)throw unavailable();
 return station;
}
/** Prefer actual bound identity over a static reservation's configured address. */
/** CAPPORT_DHCP_SERVER may list several servers (e.g. "dhcp-lan,dhcp-meeting" for the meeting VLAN). */
export function allowedDhcpServers(server?:string):string[]{return (server??'').split(',').map(v=>v.trim()).filter(Boolean);}
export const leaseServer=(l:Record<string,unknown>)=>l['active-server']||l.server;
export function verifyCapportLease(leases:unknown,source:string,mac:string,server?:string):void{
 if(!Array.isArray(leases)||leases.some(l=>!l||typeof l!=='object'))throw unavailable();
 const address=(l:Record<string,unknown>)=>l['active-address']||l.address;
 const matches=leases.filter(l=>address(l)===source);
 if(matches.length!==1)throw unavailable();
 const lease=matches[0],actualMac=normalizeMac(lease['active-mac-address']||lease['mac-address']),servers=allowedDhcpServers(server);
 if(lease.status!=='bound'||lease.disabled===true||lease.disabled==='true'||lease.blocked===true||lease.blocked==='true'||actualMac!==normalizeMac(mac)||(servers.length&&!servers.includes(String(leaseServer(lease)))))throw unavailable();
 // A device that moved VLAN keeps its old lease on the other server until it expires; uniqueness is per server.
 if(leases.filter(l=>l.status==='bound'&&leaseServer(l)===leaseServer(lease)&&normalizeMac(l['active-mac-address']||l['mac-address'])===actualMac).length!==1)throw unavailable();
}
