import {prisma} from '@/lib/prisma';
import {SESSION_PREFIX} from '@/lib/network/campaign-session-policy';
import {normalizeMac} from '@/lib/network/campaign-hotspot-policy';
import {parseGuestSession,sessionKey,withGuestLease,saveGuestSession,type CampaignGuestSession,type SessionController} from '@/lib/network/campaign-sessions';
import {isMeetingCampaignId} from './meeting-campaign';
import {MEETING_ROOM_APS} from './meeting-settings';
import {normalizeSsid,validMac} from '@/lib/network/campaign-hotspot-policy';

/** Room APs, every AP advertising the meeting SSID, the grant's AP and the AP the client roamed to. */
async function initialCachePending(client:{siteRequest(path:string):Promise<unknown>},value:CampaignGuestSession):Promise<string[]>{
 const rows=(r:unknown)=>Array.isArray((r as {data?:unknown})?.data)?((r as {data:unknown[]}).data.filter(x=>!!x&&typeof x==='object') as Record<string,any>[]):[];
 const [devices,stations]=await Promise.all([client.siteRequest('stat/device').then(rows),client.siteRequest('stat/sta').then(rows)]);
 const meetingAps=devices.filter(d=>d.type==='uap'&&Array.isArray(d.vap_table)&&d.vap_table.some((v:any)=>v?.is_guest===true&&normalizeSsid(v.essid)===normalizeSsid(value.ssid))).map(d=>normalizeMac(d.mac));
 const roamed=stations.filter(s=>normalizeMac(s.mac)===normalizeMac(value.mac)).map(s=>normalizeMac(s.ap_mac));
 return Array.from(new Set([...MEETING_ROOM_APS.map(ap=>ap.mac),normalizeMac(value.apMac),...meetingAps,...roamed].filter(mac=>validMac(mac)))).sort();
}

const cursors=new Map<string,number>();
const generation=(s:CampaignGuestSession)=>JSON.stringify([s.campaignId,s.connectionId,s.site,s.mac,s.wlanId,s.ssid,s.apMac,s.authorizedAt,s.expiresAt,s.authorizationResetEpoch,s.state,s.resetRequired,s.nativeAuthorizedAt,s.nativeExpiresAt]);

/** This only removes an ended meeting's owned native grant. The caller retains its durable queue while pending > 0. */
export async function runMeetingAccessCleanupTick(input:{connectionId:string;site:string;client:SessionController;endedMeetingIds:string[];assertLease?:()=>Promise<void>}):Promise<{pending:number;revoked:number;failed:number}>{
 const {connectionId,site,client}=input,result={pending:0,revoked:0,failed:0};
 const ids=new Set(input.endedMeetingIds.filter(id=>isMeetingCampaignId(`meeting_${id}`)).map(id=>`meeting_${id}`));
 if(!ids.size)return result;
 const prefix=SESSION_PREFIX+connectionId+':'+site+':';
 const read=()=>prisma.systemSetting.findMany({where:{key:{startsWith:prefix}}});
 const matches=(row:{key:string;value:unknown})=>{
  const s=row.value as Partial<CampaignGuestSession>|null;
  return row.key.startsWith(prefix)&&!!s&&typeof s.campaignId==='string'&&ids.has(s.campaignId)&&s.state!=='revoked'&&s.state!=='released';
 };
 const candidates=(await read()).filter(matches).flatMap(row=>{
  try{const s=parseGuestSession(row.value);if(sessionKey(s)!==row.key||s.connectionId!==connectionId||s.site!==site)throw Error('Meeting cleanup scope mismatch');return [s];}
  catch{result.failed++;return [];}
 }).sort((a,b)=>a.mac.localeCompare(b.mac));
 const cursorKey=connectionId+':'+site,start=(cursors.get(cursorKey)??0)%Math.max(1,candidates.length);
 const page=[...candidates.slice(start),...candidates.slice(0,start)].slice(0,4);
 cursors.set(cursorKey,start+page.length);
 for(const expected of page){
  try{
   const revoked=await withGuestLease(sessionKey(expected),async check=>{
    const key=sessionKey(expected),meetingId=expected.campaignId.slice('meeting_'.length);
    const fence=async()=>{await input.assertLease?.();await check();};
    const current=async()=>{
     const row=await prisma.systemSetting.findUnique({where:{key}});if(!row)return null;
     const value=parseGuestSession(row.value);
     return sessionKey(value)===key&&generation(value)===generation(expected)?value:null;
    };
    const ended=async()=>{
     const session=await prisma.attendanceSession.findUnique({where:{id:meetingId},select:{status:true,endTime:true,unifiSite:true}});
     return !!session&&session.unifiSite===site&&(session.status==='ENDED'||new Date(session.endTime).getTime()<=Date.now());
    };
    const nativeActive=async()=>{
     const response=await client.siteRequest('stat/guest') as {data?:unknown};
     if(!Array.isArray(response?.data)||response.data.some(g=>!g||typeof g!=='object'))throw Error('Invalid meeting cleanup native readback');
     const grants=(response.data as Record<string,unknown>[]).filter(g=>normalizeMac(g.mac)===expected.mac);
     if(grants.some(g=>typeof g.expired!=='boolean'))throw Error('Unknown meeting cleanup native grant state');
     return grants.some(g=>g.expired===false);
    };
    const value=await current();if(!value||!await ended())return false;
    // Read first on every retry: a prior timed-out revoke may already have succeeded.
    if(await nativeActive()){
     await fence();if(!await current()||!await ended())return false;
     try{await client.unauthorizeGuest(value.mac);}catch{/* Native readback, rather than RPC acknowledgement, decides success. */}
     if(await nativeActive())return false;
    }
    await fence();if(!await current()||!await ended())return false;
    // Native revocation does not remove the AP's forwarding cache. Keep the durable cleanup
    // job until every AP that may hold this grant confirms this exact MAC is absent (F-8952fbf06e).
    if(!client.clearGuestCache)throw Error('Meeting cleanup requires AP forwarding readback');
    const pending=await client.clearGuestCache(value,value.cachePending??await initialCachePending(client,value),async()=>{
     await fence();if(!await current()||!await ended())throw Error('Meeting cleanup generation changed');
    });
    await fence();if(!await current()||!await ended())return false;
    if(pending.length){await saveGuestSession(key,{...value,cachePending:pending});return false;}
    await saveGuestSession(key,{...value,state:'revoked',expiresAt:0,nativeExpiresAt:0,revokedAt:Date.now(),authorizationPendingUntil:0,cachePending:[]});
    return true;
   });
   if(revoked)result.revoked++;
  }catch{result.failed++;}
 }
 // Re-read so a normal login that replaced the meeting generation clears its queue safely.
 result.pending=(await read()).filter(matches).length;
 return result;
}
