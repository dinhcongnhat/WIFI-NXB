import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {resolveConnection} from '@/lib/network/connections';
import {configuredHotspotSites,controllerRows,hotspotClient} from '@/lib/network/campaign-hotspot';
import {readManagedApSnapshot,requestApBssTransition} from '@/lib/network/ap-ssh';
import {normalizeMac,normalizeSsid,validMac} from '@/lib/network/campaign-hotspot-policy';
import {MEETING_ROOM_APS,MEETING_ROOM_SSID,readMeetingSettings} from './meeting-settings';

export interface RoomStation {mac:string;signal:number;uptime:number}
export interface RoomApLoad {apMac:string;name:string;host:string;vapName:string;bssid:string;channel:number;stations:RoomStation[]}
export interface BalancerOptions {minImbalance:number;imbalanceRatio:number;maxPerRound:number;minUptimeSec:number;strongSignalDbm:number}
/** Conservative: act only on a clear imbalance, invite few clients per round,
 * never the ones sitting right next to the crowded AP, and never twice in 15 min. */
export const DEFAULT_BALANCER:BalancerOptions={minImbalance:4,imbalanceRatio:0.2,maxPerRound:3,minUptimeSec:120,strongSignalDbm:-55};
export const BALANCER_STATUS_KEY='meeting-balancer:status';
const STEER_COOLDOWN_SECONDS=900;

/** Pick the weakest settled clients on the crowded AP; they are the most likely to sit nearer the other AP. */
export function planRoomSteering(aps:RoomApLoad[],recentlySteered:Set<string>,o:BalancerOptions=DEFAULT_BALANCER):{from:RoomApLoad;to:RoomApLoad;macs:string[]}|null{
 if(aps.length!==2)return null;
 const [light,heavy]=[...aps].sort((a,b)=>a.stations.length-b.stations.length);
 const diff=heavy.stations.length-light.stations.length,total=heavy.stations.length+light.stations.length;
 if(diff<Math.max(o.minImbalance,Math.ceil(total*o.imbalanceRatio)))return null;
 const limit=Math.min(o.maxPerRound,Math.floor(diff/2));
 const macs=heavy.stations
  .filter(s=>Number.isFinite(s.signal)&&s.signal<o.strongSignalDbm&&Number.isFinite(s.uptime)&&s.uptime>=o.minUptimeSec&&!recentlySteered.has(s.mac))
  .sort((a,b)=>a.signal-b.signal).slice(0,limit).map(s=>s.mac);
 return macs.length?{from:heavy,to:light,macs}:null;
}

/** Fresh, pinned AP evidence for the room VAP on each meeting AP; null when anything is uncertain. */
async function readRoomLoads(connectionId:string,site:string):Promise<RoomApLoad[]|null>{
 const connection=await resolveConnection('UNIFI',undefined,connectionId);
 const client=hotspotClient(connection,site);
 const [devices,settings]=await Promise.all([client.siteRequest('stat/device').then(controllerRows),client.siteRequest('get/setting').then(controllerRows)]);
 const mgmt=settings.filter(s=>s.key==='mgmt');if(mgmt.length!==1)return null;
 const username=String(mgmt[0].x_ssh_username??mgmt[0].ssh_username??''),password=String(mgmt[0].x_ssh_password??mgmt[0].ssh_password??'');
 const loads:RoomApLoad[]=[];
 for(const ap of MEETING_ROOM_APS){
  const matches=devices.filter(d=>normalizeMac(d.mac)===ap.mac&&d.state===1);if(matches.length!==1)return null;
  const host=String(matches[0].ip);
  const snapshot=await readManagedApSnapshot({connectionId,site,apMac:ap.mac,host,username,password,requirePinned:true,deadlineMs:5000,priority:'background'}) as Record<string,any>;
  const vaps=(Array.isArray(snapshot?.vap_table)?snapshot.vap_table:[]).filter((v:Record<string,any>)=>normalizeSsid(v.essid)===normalizeSsid(MEETING_ROOM_SSID)&&v.radio==='na'&&v.up===true&&v.state==='RUN');
  if(vaps.length!==1)return null;
  const vap=vaps[0];
  loads.push({apMac:ap.mac,name:ap.name,host,vapName:String(vap.name),bssid:normalizeMac(vap.bssid),channel:Number(vap.channel),
   stations:(Array.isArray(vap.sta_table)?vap.sta_table:[]).map((s:Record<string,any>)=>({mac:normalizeMac(s.mac),signal:Number(s.signal),uptime:Number(s.uptime)})).filter((s:RoomStation)=>validMac(s.mac))});
 }
 // A client caught mid-roam on both radios is not a balancing candidate.
 const both=new Set(loads[0].stations.filter(s=>loads[1].stations.some(t=>t.mac===s.mac)).map(s=>s.mac));
 for(const load of loads)load.stations=load.stations.filter(s=>!both.has(s.mac));
 return loads;
}

let running=false;
export async function runMeetingApBalancerTick(deps:{readLoads?:typeof readRoomLoads;steer?:typeof requestApBssTransition}={}):Promise<void>{
 if(process.env.MEETING_AP_BALANCER_ENABLED==='false'||process.env.APP_SERVER_MODE!=='backend'||process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true'||running)return;
 running=true;
 try{
  const now=new Date();
  const sessions=await prisma.attendanceSession.findMany({where:{status:{in:['READY','ACTIVE']},endTime:{gt:now},ssid:MEETING_ROOM_SSID}});
  let site:string|null=null;
  for(const session of sessions){const settings=await readMeetingSettings(prisma,session.id);if(settings.attendanceEnabled&&settings.manageRoomWifi){site=session.unifiSite;break;}}
  if(!site)return;
  // Balance only once room broadcast is confirmed by the meeting WiFi worker.
  const roomStatus=JSON.parse(await redis.get('attendance:meeting-wifi:status')||'null');
  if(roomStatus?.status!=='active')return;
  const connection=await resolveConnection('UNIFI');
  if(!configuredHotspotSites(connection).includes(site))return;
  const loads=await (deps.readLoads??readRoomLoads)(connection.id,site);
  if(!loads)return;
  const candidates=loads.flatMap(l=>l.stations.map(s=>s.mac));
  const marks=candidates.length?await redis.mget(...candidates.map(mac=>`meeting-balancer:steered:${mac}`)):[];
  const recent=new Set(candidates.filter((_,i)=>marks[i]!==null));
  const plan=planRoomSteering(loads,recent);
  let invited=0,accepted=0;
  if(plan){
   const settings=controllerRows(await hotspotClient(connection,site).siteRequest('get/setting')).filter(s=>s.key==='mgmt');
   if(settings.length===1){
    for(const mac of plan.macs){
     if(await redis.set(`meeting-balancer:steered:${mac}`,'1','EX',STEER_COOLDOWN_SECONDS,'NX')!=='OK')continue;
     invited++;
     try{if(await (deps.steer??requestApBssTransition)({connectionId:connection.id,site,apMac:plan.from.apMac,host:plan.from.host,username:String(settings[0].x_ssh_username??settings[0].ssh_username??''),password:String(settings[0].x_ssh_password??settings[0].ssh_password??''),vapName:plan.from.vapName,mac,target:{bssid:plan.to.bssid,channel:plan.to.channel}}))accepted++;}catch{}
    }
    console.info('[meeting-balancer]',{from:plan.from.name,to:plan.to.name,counts:loads.map(l=>`${l.name}:${l.stations.length}`),invited,accepted});
   }
  }
  await redis.set(BALANCER_STATUS_KEY,JSON.stringify({lastRunAt:now.toISOString(),aps:loads.map(l=>({name:l.name,stations:l.stations.length})),invited,accepted}),'EX',120);
 }catch(error){
  console.warn('[meeting-balancer] tick skipped',error instanceof Error?error.message:'error');
 }finally{running=false;}
}
export function startMeetingApBalancer(intervalMs=20000):void{
 // The room now runs on PHÒNG HỌP T11 - 2 only: nothing to balance, and readRoomLoads
 // compares two APs. Do not poll the room AP over SSH every 20 s for nothing.
 if(MEETING_ROOM_APS.length<2)return;
 const timer=setInterval(()=>{void runMeetingApBalancerTick();},intervalMs);timer.unref?.();
}
export function resetMeetingApBalancerForTests():void{running=false;}
