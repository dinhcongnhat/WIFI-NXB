import {isIP,BlockList} from 'node:net';
import {HotspotCampaign,OwnedWlan,Wlan,matchCampaign} from './campaign-hotspot-policy';
export interface DestinationEntry {field:string;value:string}
export type DestinationCampaign=HotspotCampaign&{redirectUrl?:string|null;redirectPolicy?:unknown};
const probes=['captive.apple.com','www.apple.com','connectivitycheck.gstatic.com','connectivitycheck.android.com','clients3.google.com','www.google.com','www.msftconnecttest.com','ipv6.msftconnecttest.com','www.msftncsi.com','detectportal.firefox.com','networkcheck.kde.org','connectivity-check.ubuntu.com'];
/** Exact public DNS names only; never turn a URL into a network, wildcard or probe bypass. */
export function publicDestinationHost(raw:string,excluded:string[]):string{
 const u=new URL(raw),host=u.hostname.toLowerCase();
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port&&u.port!=='80'&&u.port!=='443'||isIP(host)||host.includes(':')||host.length>253||!host.includes('.')||!host.split('.').every(s=>/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(s))||/\.(local|localhost|internal|lan|home|test|invalid|example|onion)$/.test(host)||/^(admin|router|unifi|controller|portal)\./.test(host)||[...probes,...excluded].some(x=>host===x||host.endsWith('.'+x)||x.endsWith('.'+host)))throw Error('Unsafe campaign destination');
 return host;
}
export function campaignDestinationHosts(campaigns:DestinationCampaign[],wlans:Wlan[],owned:OwnedWlan[],site:string,now:Date,defaultSite=site,excluded:string[]=[]):string[]{
 const hosts=new Set<string>();
 for(const wlan of wlans){
  if(wlan.is_guest!==true||!owned.some(e=>e.wlanId===wlan._id))continue;
  const c=matchCampaign(wlan,wlans,campaigns,site,now,defaultSite) as DestinationCampaign|null;if(!c)continue;
  const urls:string[]=[];if(c.redirectPolicy==null&&c.redirectUrl)urls.push(c.redirectUrl);
  if(c.redirectPolicy!=null){const p=c.redirectPolicy as {version?:unknown;mode?:unknown;targets?:unknown};if(p.version!==1||!['rotation','schedule'].includes(String(p.mode))||!Array.isArray(p.targets)||p.targets.length>3)throw Error('Invalid destination policy');for(const t of p.targets){if(!t||typeof t.url!=='string')throw Error('Invalid destination target');urls.push(t.url);}}
  // One unsafe target excludes only itself; it never aborts the site's other destinations (F-a1a91ee121).
  for(const url of urls){try{hosts.add(publicDestinationHost(url,excluded));}catch{/* excluded: not preauthorized */}}
 }
 if(hosts.size>24)throw Error('Too many campaign destination hosts');return [...hosts].sort();
}
export function ownedDestinationDomains(value:unknown):DestinationEntry[]{
 if(!Array.isArray(value)||value.length>48||value.some(e=>!e||typeof e.field!=='string'||!/^allowed_subnet_([1-9]|[1-5]\d|6[0-4])$/.test(e.field)||typeof e.value!=='string'||publicDestinationHost('https://'+e.value,[])!==e.value)||new Set(value.map(e=>e.field+'='+e.value)).size!==value.length)throw Error('Invalid destination ownership');return value;
}
export function destinationDomainPlan(settings:Record<string,unknown>,hosts:string[],previous:DestinationEntry[]=[]):{patch:Record<string,string>;entries:DestinationEntry[]}{
 if(hosts.length>24||hosts.some(h=>publicDestinationHost('https://'+h,[])!==h))throw Error('Invalid destination domains');
 const owned=ownedDestinationDomains(previous).filter(e=>settings[e.field]===e.value),patch:Record<string,string>={},entries:DestinationEntry[]=[];
 for(const e of owned)if(hosts.includes(e.value))entries.push(e);else patch[e.field]='';
 for(const host of [...new Set(hosts)].sort()){
  if(Object.entries(settings).some(([k,v])=>/^allowed_subnet_\d+$/.test(k)&&patch[k]!==''&&v===host))continue;
  let slot=1;while(slot<=64&&(Object.hasOwn(patch,`allowed_subnet_${slot}`)?patch[`allowed_subnet_${slot}`]:settings[`allowed_subnet_${slot}`]))slot++;
  if(slot>64)throw Error('Destination preauthorization list is full');const field=`allowed_subnet_${slot}`;patch[field]=host;entries.push({field,value:host});
 }
 return {patch,entries:entries.sort((a,b)=>a.field.localeCompare(b.field))};
}
const nonPublic=new BlockList();
for(const [ip,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['192.88.99.0',24],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]] as const)nonPublic.addSubnet(ip,prefix,'ipv4');
/** DNS addresses validate public routing only; they are never preauthorized (shared CDN IPs). */
export function isPublicDestinationIPv4(ip:string):boolean{return isIP(ip)===4&&!nonPublic.check(ip,'ipv4');}
const publicV6=new BlockList(),reservedV6=new BlockList();publicV6.addSubnet('2000::',3,'ipv6');
for(const [ip,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]] as const)reservedV6.addSubnet(ip,prefix,'ipv6');
export function isPublicDestinationAddress(ip:string):boolean{return isIP(ip)===4?isPublicDestinationIPv4(ip):isIP(ip)===6&&publicV6.check(ip,'ipv6')&&!reservedV6.check(ip,'ipv6');}
