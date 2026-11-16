import {normalizeMac,validMac} from './campaign-hotspot-policy';
type Row=Record<string,unknown>;
export interface FdbApAttachment {apMac:string;observedAt:number}
export interface FdbObservation {hosts:Row[];neighbors:Row[]}
/** Location hint only: callers still require pinned AP + live hostapd/WLAN/IP proof. */
export function uniqueFdbApAttachment(mac:string,managedApMacs:string[],observations:FdbObservation[],observedAt:number):FdbApAttachment|null {
 const target=normalizeMac(mac),aps=new Set(managedApMacs.map(normalizeMac)),found=new Set<string>();if(!validMac(target))return null;
 for(const {hosts,neighbors} of observations){
  const ports=new Set(hosts.filter(h=>normalizeMac(h['mac-address'])===target&&String(h.local)!=='true'&&String(h.dynamic)==='true'&&typeof h['on-interface']==='string').map(h=>h['on-interface'] as string));
  // Multiple VLAN/port learnings cannot be reduced to an arbitrary row.
  if(ports.size!==1)continue;
  const port=Array.from(ports)[0],near=neighbors.filter(n=>String(n.interface??'').split(',').map(v=>v.trim()).includes(port));
  const macs=new Set(near.map(n=>normalizeMac(n['mac-address'])).filter(validMac));
  if(macs.size!==1)continue;const apMac=Array.from(macs)[0];if(aps.has(apMac))found.add(apMac);
 }
 return found.size===1?{apMac:Array.from(found)[0],observedAt}:null;
}
export async function readPortalFdbAttachment(mac:string,managedApMacs:string[]):Promise<FdbApAttachment|null>{
 if(process.env.UNIFI_PORTAL_FDB_ENABLED!=='true')return null;
 try{
  const [{prisma},{resolveConnection},{readPinnedMikrotikSnapshot}]=await Promise.all([import('@/lib/prisma'),import('./connections'),import('./mikrotik-ssh-readonly')]);
  const configured=await prisma.networkConnection.findMany({where:{provider:'MIKROTIK'},select:{id:true,config:true}});
  const switches=configured.filter(row=>['core-switch','access-switch'].includes(String((row.config as Record<string,unknown>)?.deviceRole)));
  if(!switches.length||switches.length>8)return null;
  const snapshots=await Promise.allSettled(switches.map(async row=>{const connection=await resolveConnection('MIKROTIK',undefined,row.id);return readPinnedMikrotikSnapshot(connection,['/interface/bridge/host','/ip/neighbor'],2500);}));
  // Partial topology must not hide a competing attachment.
  if(snapshots.some(result=>result.status==='rejected'))return null;
  return uniqueFdbApAttachment(mac,managedApMacs,snapshots.flatMap(result=>result.status==='fulfilled'?[{hosts:result.value['/interface/bridge/host']??[],neighbors:result.value['/ip/neighbor']??[]}]:[]),Date.now());
 }catch{return null;}
}
