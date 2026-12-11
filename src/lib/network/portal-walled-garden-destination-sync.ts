import {lookup} from 'node:dns/promises';
import {Prisma} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {destinationDomainPlan,isPublicDestinationAddress,ownedDestinationDomains,publicDestinationHost,DestinationEntry} from './portal-walled-garden-destinations';
interface Controller {siteRequest(path:string,method?:string,body?:unknown):Promise<any>}
export const DESTINATION_DOMAINS_PREFIX='campaignHotspot:destinationDomains:';
const snapshot=(s:Record<string,unknown>)=>JSON.stringify(Object.entries(s).filter(([k])=>/^allowed_subnet_\d+$/.test(k)||['portal_enabled','auth','custom_ip'].includes(k)).sort(([a],[b])=>a.localeCompare(b)));
/** Worker-only under the renewable hotspot lease. No destination IPs or portal request path writes. */
export async function syncCampaignDestinationWalledGarden(scopeKey:string,client:Controller,hosts:string[],assertLease:()=>Promise<void>,excluded:string[]=[]):Promise<void>{
 if(!/^campaignHotspot:owned:[a-zA-Z\d_-]{1,100}:[a-zA-Z\d_-]{1,100}$/.test(scopeKey))throw Error('Invalid destination scope');
 if(hosts.length>24)throw Error('Too many destination domains');
 const key=scopeKey.replace('campaignHotspot:owned:',DESTINATION_DOMAINS_PREFIX);
 const stored=await prisma.systemSetting.findUnique({where:{key}}),state=stored?.value as {version?:unknown;scopeKey?:unknown;entries?:unknown}|undefined;
 if(state&&(state.version!==1||state.scopeKey!==scopeKey))throw Error('Destination ownership identity mismatch');
 const previous=state?ownedDestinationDomains(state.entries):[];
 if(!hosts.length&&!previous.length)return;
 // DNS calls are capped and finite. Do not authorize any address, including shared CDN IPs.
 // Re-validated every tick and per host: a host that fails (or rebinds to a private address) is
 // excluded, so the plan below revokes its slot while the other destinations keep syncing (F-a1a91ee121).
 const verified:string[]=[];
 for(const host of hosts){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   publicDestinationHost('https://'+host,excluded);
   const addresses=await Promise.race([lookup(host,{all:true}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Destination DNS timeout')),2000);})]);
   if(!addresses.length||addresses.length>16||addresses.some(a=>!isPublicDestinationAddress(a.address)))throw Error('Non-public destination DNS');
   verified.push(host);
  }catch(error){console.warn('[walled-garden] destination excluded',{host,reason:error instanceof Error?error.message:'invalid'});}
  finally{if(timer)clearTimeout(timer);}
 }
 const read=async()=>{const response=await client.siteRequest('get/setting');const rows=response?.data;if(!Array.isArray(rows))throw Error('Invalid destination settings');const settings=rows.filter((r:any)=>r?.key==='guest_access');if(settings.length!==1||settings[0].portal_enabled!==true||settings[0].auth!=='custom'||!process.env.UNIFI_PORTAL_SERVER||settings[0].custom_ip!==process.env.UNIFI_PORTAL_SERVER)throw Error('External portal configuration changed');return settings[0] as Record<string,unknown>;};
 const settings=await read(),plan=destinationDomainPlan(settings,verified,previous.filter(e=>!excluded.includes(e.value)));
 const save=async(entries:DestinationEntry[])=>{await assertLease();const value={version:1,scopeKey,entries:entries.map(e=>({...e})),updatedAt:new Date().toISOString()} as Prisma.InputJsonValue;await prisma.systemSetting.upsert({where:{key},create:{key,value},update:{value}});};
 if(Object.keys(plan.patch).length){
  const intent=[...new Map([...previous,...plan.entries].map(e=>[e.field+'='+e.value,e])).values()];await save(intent);
  if(snapshot(await read())!==snapshot(settings))throw Error('Concurrent destination policy edit');
  await assertLease();const response=await client.siteRequest('set/setting/guest_access','POST',plan.patch);if(response?.meta?.rc!=='ok')throw Error('Destination policy update refused');
  const after=await read();if(Object.entries(plan.patch).some(([k,v])=>(after[k]||'')!==v))throw Error('Destination policy readback failed');
 }
 if(Object.keys(plan.patch).length||JSON.stringify(previous)!==JSON.stringify(plan.entries))await save(plan.entries);
}
