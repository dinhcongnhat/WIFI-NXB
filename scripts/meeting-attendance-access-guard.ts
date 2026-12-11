import {hasMeetingGuestAdmission} from '../src/lib/attendance/meeting-guests';
/** Temporary scoped enforcement without restarting the live Portal or meeting. */
import {createHash} from 'node:crypto';
import {decryptCredentials} from '../src/lib/network/secrets';
import {prisma} from '../src/lib/prisma';
import {redis} from '../src/lib/redis';
import {resolveConnection} from '../src/lib/network/connections';
import {hotspotClient,controllerRows} from '../src/lib/network/campaign-hotspot';
import {readMeetingSettings} from '../src/lib/attendance/meeting-settings';
import {readManagedApAttendanceStations,readManagedApSnapshot,purgeApGuestMac,disconnectApGuest} from '../src/lib/network/ap-ssh';
import {sessionKey,withGuestLease,parseGuestSession,saveGuestSession} from '../src/lib/network/campaign-sessions';
import {matchesGuestVap} from '../src/lib/network/unifi-vap-identity';

const sessionId=process.env.MEETING_GUARD_SESSION_ID||'';
const apply=process.env.MEETING_GUARD_APPLY==='true';
const once=process.env.MEETING_GUARD_ONCE==='true';
const nudgeTargets=new Set((process.env.MEETING_GUARD_NUDGE_MACS||'').split(',').filter(Boolean));
const nudgeEpoch=process.env.MEETING_GUARD_NUDGE_EPOCH||'initial';
if(!/^[a-zA-Z0-9_-]{1,60}$/.test(nudgeEpoch))throw Error('Invalid reconnect batch');
const nudgeMarker=(mac:string)=>'attendance:access-guard:nudged:'+sessionId+':'+nudgeEpoch+':'+mac;
if(!/^[a-f\d-]{36}$/.test(sessionId))throw Error('Explicit meeting guard session required');
const campaignId='meeting_'+sessionId;
const fixedAps=['a4:f8:ff:32:b4:b7','a4:f8:ff:32:c5:58'];
const started=Date.now(),statusKey='attendance:access-guard:'+sessionId;
let stop=false;
process.on('SIGTERM',()=>{stop=true;});process.on('SIGINT',()=>{stop=true;});

async function tick(){
 const session=await prisma.attendanceSession.findUnique({where:{id:sessionId},select:{status:true,startTime:true,endTime:true,ssid:true,unifiSite:true,targetApMacs:true}});
 if(!session||session.status==='ENDED'||session.endTime<=new Date()){stop=true;return {status:'ended'};}
 const settings=await readMeetingSettings(prisma,sessionId);
 const targets=Array.isArray(session.targetApMacs)?session.targetApMacs.map(String).sort():[];
 if(session.status!=='ACTIVE'||session.startTime>new Date()||session.ssid!=='WIFI PHÒNG HỌP'||session.unifiSite!=='default'||JSON.stringify(targets)!==JSON.stringify([...fixedAps].sort())||!settings.attendanceEnabled||!settings.manageRoomWifi)throw Error('Meeting guard scope does not match');
 const connection=await resolveConnection('UNIFI'),client=hotspotClient(connection,session.unifiSite);
 const [devices,mgmtRows]=await Promise.all([client.siteRequest('stat/device').then(controllerRows),client.siteRequest('get/setting').then(controllerRows)]);
 const mgmt=mgmtRows.filter(s=>s.key==='mgmt');if(mgmt.length!==1)throw Error('Management settings ambiguous');
 const aps=targets.map(mac=>{const rows=devices.filter(d=>d.mac===mac&&d.state===1);if(rows.length!==1)throw Error('Room AP unavailable');return rows[0] as Record<string,any>;});
 const input=(ap:Record<string,any>)=>({connectionId:connection.id,site:session.unifiSite,apMac:String(ap.mac),host:String(ap.ip),username:String(mgmt[0].x_ssh_username??mgmt[0].ssh_username??''),password:String(mgmt[0].x_ssh_password??mgmt[0].ssh_password??''),requirePinned:true,deadlineMs:6000});
 const snapshots=await Promise.all(aps.map(async ap=>({ap,rows:await readManagedApAttendanceStations({...input(ap),ssid:session.ssid,controllerVaps:ap.vap_table})})));
 const candidates=new Map<string,{ap:Record<string,any>;wlanId:string}[]>();
 for(const {ap,rows} of snapshots)for(const station of rows.filter(r=>r.authorized===true||nudgeTargets.has(r.mac))){
  const vaps=ap.vap_table.filter((v:Record<string,any>)=>v.essid===session.ssid&&v.is_guest===true&&typeof v.wlanconf_id==='string');
  const ids=Array.from(new Set(vaps.map((v:Record<string,any>)=>v.wlanconf_id))) as string[];
  if(ids.length!==1)continue;
  // One location per AP: a dual-band association must not look like roaming (F-59005b735f).
  const seen=candidates.get(station.mac)||[];if(!seen.some(l=>l.ap.mac===ap.mac))candidates.set(station.mac,[...seen,{ap,wlanId:ids[0]}]);
 }
 const results:{mac:string;outcome:string;reason?:string}[]=[];
 for(const [mac,locations] of candidates){
  const key=sessionKey({connectionId:connection.id,site:session.unifiSite,mac});
  // Most candidates are legitimate. Do not acquire their lease or contact their radio individually.
  const eligible=async()=>{
   const registration=await prisma.attendanceRegistration.findFirst({where:{sessionId,primaryMac:mac},select:{id:true}});
   if(registration||await hasMeetingGuestAdmission(sessionId,mac))return {protected:true,record:null};
   const record=await prisma.systemSetting.findUnique({where:{key}});
   return {protected:false,record};
  };
  if((await eligible()).protected){results.push({mac,outcome:'protected-attendee'});continue;}
  // Multi-AP association is no longer a reason to skip: revocation and purge cover every room AP,
  // and each observed location is disconnected (F-59005b735f).
  const bulkAuthorized=snapshots.some(s=>s.rows.some(r=>r.mac===mac&&r.authorized===true));
  if(!bulkAuthorized&&await redis.exists(nudgeMarker(mac)))continue;
  try{await withGuestLease(key,async check=>{
   const first=await eligible();if(first.protected){results.push({mac,outcome:'protected-new-consent'});return;}
   const generation=JSON.stringify(first.record?.value??null);
   const guard=async()=>{
    await check();const [live,current]=await Promise.all([prisma.attendanceSession.findUnique({where:{id:sessionId},select:{status:true,endTime:true,ssid:true,unifiSite:true,targetApMacs:true}}),eligible()]);
    if(!live||live.status!=='ACTIVE'||live.endTime<=new Date()||live.ssid!==session.ssid||live.unifiSite!==session.unifiSite||JSON.stringify(live.targetApMacs)!==JSON.stringify(session.targetApMacs)||current.protected||JSON.stringify(current.record?.value??null)!==generation)throw Error('New attendance, consent or scope protected');
   };
   await guard();
   const live:typeof locations=[];
   for(const location of locations){
    const snapshot=await readManagedApSnapshot({...input(location.ap),stationMac:mac}) as any;
    const exact=snapshot.vap_table?.filter((v:any)=>matchesGuestVap(v,location.wlanId,location.ap.vap_table)&&v.essid===session.ssid&&v.sta_table?.some((s:any)=>s.mac===mac));
    if(exact?.length&&(snapshot.guestAuthorizedMacs?.includes(mac)||nudgeTargets.has(mac)))live.push(location);
   }
   if(!live.length){results.push({mac,outcome:'skip-no-live-forwarding'});return;}
   const native=controllerRows(await client.siteRequest('stat/guest')).filter(g=>g.mac===mac);
   // Several live grants are revoked together by MAC; they are not an exemption (F-9b69a82cb1).
   if(native.some(g=>typeof g.expired!=='boolean'))throw Error('Ambiguous native grants');
   if(!apply){results.push({mac,outcome:'would-revoke-unregistered-or-no-connect'});return;}
   await guard();
   // Remove old guest attestations before the native grant, so a stale browser
   // cannot reuse the bypass while this MAC's grant lease is held.
   const bypassAttempts=await prisma.portalGrantAttempt.findMany({where:{connectionId:connection.id,site:session.unifiSite,campaignId,mac},select:{id:true,encryptedContext:true}});
   for(const attempt of bypassAttempts){const token=decryptCredentials(attempt.encryptedContext).apiKey;if(token)await redis.del('attendance:skip:'+createHash('sha256').update(token).digest('hex'));}
   await redis.del('attendance:guest:'+sessionId+':'+mac);
   await prisma.portalGrantAttempt.updateMany({where:{id:{in:bypassAttempts.map(a=>a.id)}},data:{state:'expired',expiresAt:new Date(),errorCode:'ATTENDANCE_REQUIRED',leaseUntil:null,revision:{increment:1}}});
   await guard();
   if(native.some(g=>g.expired===false))await client.unauthorizeGuest(mac);
   let revoked=false;
   for(let attempt=0;attempt<5;attempt++){if(attempt)await new Promise(r=>setTimeout(r,500));await guard();const after=controllerRows(await client.siteRequest('stat/guest')).filter(g=>g.mac===mac);if(after.every(g=>g.expired===true)){revoked=true;break;}}
   if(!revoked)throw Error('Native revocation not confirmed');
   for(const peer of aps)await purgeApGuestMac({...input(peer),mac,assertLease:guard});
   // One nudge per MAC for this session, never repeated on every observer tick.
   await guard();
   const marker=nudgeMarker(mac);
   if(await redis.set(marker,'1','EX',43200,'NX')==='OK')for(const {ap,wlanId} of live)await disconnectApGuest({...input(ap),mac,wlanId,ssid:session.ssid,controllerVaps:ap.vap_table,assertLease:guard});
   await guard();
   if(first.record){const prior=parseGuestSession(first.record.value);await saveGuestSession(key,{...prior,state:'revoked',expiresAt:0,nativeExpiresAt:0,authorizationPendingUntil:0,resetRequired:true,revokedAt:Date.now()});}
   results.push({mac,outcome:'revoked-and-prompted'});
  });}catch(e){results.push({mac,outcome:'skipped-or-retry',reason:e instanceof Error?e.message:'Unavailable'});}
 }
 return {status:'watching',apply,associated:snapshots.reduce((n,s)=>n+s.rows.length,0),counts:results.reduce((o,r)=>(o[r.outcome]=(o[r.outcome]||0)+1,o),{} as Record<string,number>),actions:results.filter(r=>r.outcome!=='protected-attendee')};
}
(async()=>{try{while(!stop&&Date.now()-started<8*60*60*1000){try{const state={sessionId,at:new Date().toISOString(),...await tick()};await redis.set(statusKey,JSON.stringify(state),'EX',120);console.log(JSON.stringify(state));}catch(e){console.error(JSON.stringify({at:new Date().toISOString(),status:'retry',error:e instanceof Error?e.message:'Unavailable'}));}if(once||stop)break;await new Promise(r=>setTimeout(r,15000));}}finally{await prisma.$disconnect();redis.disconnect();}})().catch(()=>{process.exitCode=1;});
