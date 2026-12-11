import {readSessionPolicyConfig,sessionPolicyKey,previousWorkSessionBoundary,originalWorkSessionBoundary,validStoredWorkBoundary,rollingWorkResetEnabled,nightlyWorkResetEnabled,nightlyWorkResetStartedAt,previousNightlyWorkBoundary,type CampaignSessionPolicy} from './campaign-session-policy';
import {CampaignHotspotError,normalizeMac,validMac} from './campaign-hotspot-policy';
export function campaignResetKey(id:string):string{if(!/^[a-zA-Z\d_-]{1,100}$/.test(id))throw new CampaignHotspotError('Chiến dịch không hợp lệ.',400);return 'campaignHotspot:reset:'+id;}
export function deviceWorkResetKey(id:string,mac:string):string {
 campaignResetKey(id);const canonical=normalizeMac(mac);if(!validMac(canonical))throw new CampaignHotspotError('Định danh Reset thiết bị không hợp lệ.',503);
 return `campaignHotspot:deviceWorkReset:${id}:${canonical}`;
}
function rollingEpochBase():number {
 const started=Date.parse(process.env.UNIFI_WORK_RESET_ROLLING_STARTED_AT??'');
 if(!Number.isFinite(started)||started>Date.now())throw new CampaignHotspotError('Chưa có mốc triển khai Reset theo thiết bị.',503);
 return originalWorkSessionBoundary(started);
}
/** A scheduled cutoff must not rotate every client's token at the base clock. */
/** `gateway`: MikroTik Hotspot campaigns never write UniFi per-device rolling markers, so the rolling
 * override does not apply; nightly mode always rotates at the nightly cutoff (F-18d0de30bc). */
export async function campaignResetEpoch(db:{systemSetting?:{findUnique:(args:any)=>Promise<any>}},id:string,mac?:string,options:{gateway?:boolean}={}):Promise<string>{
 if(!db.systemSetting)return '';const key=campaignResetKey(id);const row=await db.systemSetting.findUnique({where:{key}});const policy=readSessionPolicyConfig((await db.systemSetting.findUnique({where:{key:sessionPolicyKey(id)}}))?.value);
 let boundary=policy.workResetMode==='nightly'?previousNightlyWorkBoundary(Date.now()):previousWorkSessionBoundary(Date.now());
 if(policy.workSessionEnabled&&rollingWorkResetEnabled()&&mac&&!options.gateway){
  boundary=rollingEpochBase();if(nightlyWorkResetEnabled()){const night=previousNightlyWorkBoundary(Date.now());if(night>=nightlyWorkResetStartedAt())boundary=Math.max(boundary,night);}const marker=await db.systemSetting.findUnique({where:{key:deviceWorkResetKey(id,mac)}});
  if(marker){const v=marker.value;if(v?.version!==1||!Number.isFinite(v.boundary)||v.boundary>Date.now()||!validStoredWorkBoundary(v.boundary)||!Number.isFinite(v.enabledAt))throw new CampaignHotspotError('Mốc Reset thiết bị không hợp lệ.',503);if(v.enabledAt===policy.workSessionEnabledAt)boundary=Math.max(boundary,v.boundary);}
  if(policy.workResetMode==='nightly')boundary=Math.max(boundary,previousNightlyWorkBoundary(Date.now()));
 }
 const workEpoch=policy.workSessionEnabled?`w-${policy.workSessionEnabledAt}-${boundary}`:'';if(!row)return workEpoch;
 if(row.value?.version!==1||typeof row.value.epoch!=='string'||!/^[a-zA-Z\d_-]{1,100}$/.test(row.value.epoch))throw new CampaignHotspotError('Dữ liệu Reset WiFi không hợp lệ.',503);return workEpoch?`${row.value.epoch}-${workEpoch}`:row.value.epoch;
}
/** Called only inside the owning MAC lease immediately before its durable reset. */
export async function advanceDeviceWorkReset(db:{systemSetting:{findUnique:(args:any)=>Promise<any>;upsert:(args:any)=>Promise<any>}},id:string,mac:string,policy:CampaignSessionPolicy,boundary:number,check:()=>Promise<void>):Promise<void>{
 if(!rollingWorkResetEnabled()||!policy.workSessionEnabled)return;
 if(!Number.isFinite(boundary)||boundary>Date.now()||previousWorkSessionBoundary(boundary)!==boundary)throw new CampaignHotspotError('Mốc Reset thiết bị chưa đến hạn.',503);
 const key=deviceWorkResetKey(id,mac);await check();const prior=await db.systemSetting.findUnique({where:{key}});
 if(prior?.value?.version===1&&prior.value.enabledAt===policy.workSessionEnabledAt&&Number.isFinite(prior.value.boundary)&&prior.value.boundary>=boundary)return;
 await check();const value={version:1,enabledAt:policy.workSessionEnabledAt,boundary,resetAt:Date.now()};await db.systemSetting.upsert({where:{key},create:{key,value},update:{value}});
}
