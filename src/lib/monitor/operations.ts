/** Pure evidence conversion: missing observations never become healthy samples. */
type Row=Record<string,any>;
export interface OperationalAlert {code:string;message:string}
const number=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:typeof value==='string'&&value.trim()&&Number.isFinite(Number(value))?Number(value):undefined;
function ipv4(value:unknown):number|undefined {
 if(typeof value!=='string'||!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value))return;
 const parts=value.split('.').map(Number);if(parts.some(n=>n>255))return;
 return parts.reduce((n,part)=>n*256+part,0);
}
/** RouterOS /ip/pool normally supplies ranges rather than capacity counters.
 * Counting every unique reserved lease is conservative, including quarantined IPs. */
function rangeCapacity(pool:Row,leases:Row[]):{total:number;free:number}|undefined {
 if(typeof pool.ranges!=='string'||!pool.ranges.trim())return;
 const ranges:Array<[number,number]>=[];
 for(const entry of pool.ranges.split(',')){
  const parts=entry.trim().split('-');if(parts.length>2)return;
  const start=ipv4(parts[0]),end=ipv4(parts[1]??parts[0]);if(start===undefined||end===undefined||end<start)return;
  ranges.push([start,end]);
 }
 ranges.sort((a,b)=>a[0]-b[0]);const merged:Array<[number,number]>=[];
 for(const range of ranges){const last=merged.at(-1);if(last&&range[0]<=last[1]+1)last[1]=Math.max(last[1],range[1]);else merged.push([...range]);}
 const total=merged.reduce((n,[start,end])=>n+end-start+1,0),reserved=new Set<number>();
 for(const lease of leases){const address=ipv4(lease['active-address']||lease.address);if(address!==undefined&&merged.some(([start,end])=>address>=start&&address<=end))reserved.add(address);}
 return {total,free:Math.max(0,total-reserved.size)};
}
export function dhcpOperations(pools:Row[],leases:Row[]){
 const alerts:OperationalAlert[]=[];
 const observations=pools.map(pool=>{
  const estimated=pool.total===undefined&&pool.available===undefined?rangeCapacity(pool,leases):undefined;
  const total=number(pool.total)??estimated?.total,free=number(pool.available)??estimated?.free,metrics:Record<string,number>={};
  if(total!==undefined&&total>0&&free!==undefined&&free>=0&&free<=total){metrics['dhcp.free.percent']=free/total*100;metrics['dhcp.free.count']=free;if(metrics['dhcp.free.percent']<20)alerts.push({code:`dhcp-pool-low:${pool.name}`,message:`DHCP pool ${pool.name} has less than 20% free addresses`});}
  return {name:String(pool.name||pool['.id']||'unknown'),metrics};
 });
 const conflicts=leases.filter(l=>l.status==='conflict');
 for(const lease of conflicts)alerts.push({code:`dhcp-conflict:${lease.address}`,message:`DHCP conflict at ${lease.address}; address remains quarantined`});
 return {pools:observations,conflicts:conflicts.length,alerts};
}
export function apOperations(device:Row):Record<string,number>{
 const online=device.state===1||['online','connected'].includes(device.status);
 if(!online||device.type!=='uap'||device.uplink?.type!=='wire')return {};
 const speed=number(device.uplink.speed);return speed!==undefined&&speed>0?{'uplink.mbps':speed}:{};
}
export function workerOperations(value:unknown,now=Date.now()):Record<string,number>{
 const row=value as Row|null,at=typeof row?.lastRunAt==='string'?Date.parse(row.lastRunAt):NaN;
 if(!Number.isFinite(at)||at>now)return {'worker.heartbeat.missing':1};
 const metrics:Record<string,number>={'worker.heartbeat.missing':0,'worker.age.seconds':(now-at)/1000};
 for(const field of ['failed','blocked','legacyBlocked']){const value=number(row?.[field]);if(value!==undefined&&value>=0)metrics[`worker.${field}.count`]=value;}
 for(const field of ['pending','pendingOldestAgeMs','recoveryOldestAgeMs']){const value=number(row?.[field]);if(value!==undefined&&value>=0)metrics[`worker.${field}`]=value;}
 return metrics;
}
export function certificateOperations(validTo:string,now=Date.now()):Record<string,number>{
 const expires=Date.parse(validTo);if(!Number.isFinite(expires))throw Error('TLS certificate expiry unavailable');return {'tls.remaining.days':(expires-now)/86400000};
}

/** RouterOS DHCP Alert reports unknown DHCP server MACs, independently of ARP conflicts. */
export function dhcpAlertOperations(rows:Row[]){
 const enabled=rows.filter(row=>row&&typeof row.interface==='string'&&row.interface.trim()&&row.disabled!==true&&row.disabled!=='true');
 const servers=new Set<string>();
 for(const row of enabled){const raw=row['unknown-server'];for(const item of Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/[;,\s]+/):[]){if(typeof item==='string'&&/^([a-f\d]{2}:){5}[a-f\d]{2}$/i.test(item))servers.add(item.toLowerCase());}}
 return {metrics:{'dhcp.alert.enabled.count':enabled.length,'dhcp.unknownServers.count':servers.size},alerts:[...servers].sort().map(mac=>({code:`dhcp-unknown-server:${mac}`,message:`DHCP Alert detected an unapproved server ${mac}; investigate its switch port before containment`}))};
}
