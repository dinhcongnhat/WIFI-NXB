import {createHash,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';
import {CAPPORT_ORIGIN,resolveCapportSource,verifyCapportLease} from './capport-identity';
import {CampaignHotspotError,normalizeMac,validMac} from './campaign-hotspot-policy';
type Environment=Record<string,string|undefined>;
const failure=(status:number)=>new CampaignHotspotError('Không xác minh được nguồn kết nối WiFi. Vui lòng thử lại.',status);

/** Only Caddy can seal the transport peer. Generic forwarding headers are never identity. */
export function resolveSealedRequestSource(request:Request,env:Environment=process.env):string|null {
 const secret=env.CAPPORT_PROXY_TOKEN??'',provided=request.headers.get('x-portal-proxy-token')??'';
 if(Buffer.byteLength(secret)<32||Buffer.byteLength(secret)>512||Buffer.byteLength(provided)>512)return null;
 if(!timingSafeEqual(createHash('sha256').update(secret).digest(),createHash('sha256').update(provided).digest()))return null;
 if(request.headers.get('x-portal-proto')!=='https'||request.headers.get('x-portal-authority')!==new URL(CAPPORT_ORIGIN).host)return null;
 const source=request.headers.get('x-portal-client-ip')??'';
 return isIP(source)?source:null;
}

/** Saved default only: request parameters cannot select another router or trigger legacy imports. */
async function readPortalLeases():Promise<unknown>{
 const [{prisma},{decryptCredentials},{MikrotikClient}]=await Promise.all([import('@/lib/prisma'),import('./secrets'),import('@/lib/mikrotik')]);
 const routers=await prisma.networkConnection.findMany({where:{provider:'MIKROTIK',isDefault:true}});
 if(routers.length!==1)throw failure(503);
 const router=routers[0],config=(router.config??{}) as Record<string,unknown>,credentials=decryptCredentials(router.encryptedCredentials);
 const client=new MikrotikClient({host:router.baseUrl,username:router.username||'',password:credentials.password||'',timeoutMs:5000,allowInsecure:config.allowInsecure===true});
 return client.rawGet('/ip/dhcp-server/lease');
}

/** Recheck each discovery/grant request against current DHCP, including already-active clients. */
export async function assertPortalRequestSource(request:Request,mac:string,options:{env?:Environment;readLeases?:()=>Promise<unknown>}={}):Promise<string|null>{
 const env=options.env??process.env;
 if(env.PORTAL_SOURCE_BINDING_ENABLED!=='true')return null;
 if(env.PORTAL_SOURCE_PRESERVED!=='true')throw failure(503);
 const source=resolveSealedRequestSource(request,env),normalized=normalizeMac(mac);
 if(!source||!validMac(normalized)||(parseInt(normalized.slice(0,2),16)&1)!==0)throw failure(403);
 // Reuse the strict configured guest-CIDR and infrastructure exclusions. CAPPORT
 // enablement is independent: this protection also covers standalone Open Portal.
 const headers=new Headers();
 for(const suffix of ['client-ip','proxy-token','proto','authority'])headers.set('x-capport-'+suffix,request.headers.get('x-portal-'+suffix)??'');
 try{resolveCapportSource(new Request(CAPPORT_ORIGIN,{headers}),{...env,CAPPORT_ENABLED:'true',CAPPORT_SOURCE_PRESERVED:'true'});}catch{throw failure(403);}
 let leases:unknown;
 try{leases=await (options.readLeases??readPortalLeases)();}catch{throw failure(503);}
 try{verifyCapportLease(leases,source,normalized,env.CAPPORT_DHCP_SERVER);}catch{throw failure(403);}
 return source;
}
