import {isIP} from 'node:net';
import {guestFlag,matchCampaign,type Wlan,type HotspotCampaign,type OwnedWlan} from './campaign-hotspot-policy';
interface Client {siteRequest(path:string,method?:string,body?:unknown):Promise<any>}
/** Site-wide portal settings are safe to initialize only when every guest WLAN is campaign-managed. */
export async function ensureCampaignPortal(input:{client:Client;site:string;defaultSite:string;wlans:Wlan[];campaigns:HotspotCampaign[];owned:OwnedWlan[];now:Date;assertLease:()=>Promise<void>;explicitManagedSetup?:boolean}):Promise<{ready:boolean;adoptGuestWlans:string[];reason?:string}>{
 const targets=input.wlans.filter(w=>matchCampaign(w,input.wlans,input.campaigns,input.site,input.now,input.defaultSite));
 if(!targets.length)return {ready:false,adoptGuestWlans:[],reason:'no-effective-campaign'};
 const server=process.env.UNIFI_PORTAL_SERVER,raw=process.env.NEXT_PUBLIC_APP_URL;
 if(!server||isIP(server)!==4||!raw)throw Error('Portal server is not configured');
 const origin=new URL(raw);if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Invalid portal origin');
 const ids=new Set(targets.map(w=>w._id));
 if(input.wlans.some(w=>guestFlag(w)&&!ids.has(w._id)&&!input.owned.some(o=>o.wlanId===w._id)))return{ready:false,adoptGuestWlans:[],reason:'foreign-guest-wlan'};
 const response=await input.client.siteRequest('get/setting');const settings=Array.isArray(response?.data)?response.data.filter((s:any)=>s.key==='guest_access'):[];
 if(settings.length!==1)throw Error('Missing guest portal settings');const current=settings[0];
 if(!input.explicitManagedSetup&&current.auth&&current.auth!=='none'&&!(current.auth==='custom'&&current.custom_ip===server))return{ready:false,adoptGuestWlans:[],reason:'portal-managed-elsewhere'};
 const patch:Record<string,unknown>={};for(const [k,v]of Object.entries({portal_enabled:true,auth:'custom',custom_ip:server,redirect_https:false,redirect_to_https:false}))if(current[k]!==v)patch[k]=v;
 for(const value of [server+'/32',origin.hostname]){
  if(Object.entries({...current,...patch}).some(([k,v])=>/^allowed_subnet_\d+$/.test(k)&&(v===value||(value.endsWith('/32')&&v===server))))continue;
  let slot=1;while(slot<=64&&(patch[`allowed_subnet_${slot}`]??current[`allowed_subnet_${slot}`]))slot++;
  if(slot>64)throw Error('Portal preauthorization list is full');patch[`allowed_subnet_${slot}`]=value;
 }
 if(Object.keys(patch).length){
  await input.assertLease();const result=await input.client.siteRequest('set/setting/guest_access','POST',patch);if(result?.meta?.rc!=='ok')throw Error('Controller refused external portal setup');
  const readback=await input.client.siteRequest('get/setting');const rows=readback?.data?.filter((s:any)=>s.key==='guest_access');
  if(!Array.isArray(rows)||rows.length!==1||Object.entries(patch).some(([k,v])=>rows[0][k]!==v))throw Error('External portal readback failed');
 }
 return{ready:true,adoptGuestWlans:targets.filter(w=>guestFlag(w)&&!input.owned.some(o=>o.wlanId===w._id)).map(w=>w._id)};
}
