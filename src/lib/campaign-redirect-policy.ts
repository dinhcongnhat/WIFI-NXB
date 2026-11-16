import {normalizeRedirectUrl} from './redirect-url';
export interface CampaignRedirectTarget {id:string;url:string;startTime?:string;endTime?:string}
export interface CampaignRedirectPolicy {version:1;mode:'rotation'|'schedule';targets:CampaignRedirectTarget[]}
export class CampaignRedirectPolicyError extends Error {}
const minute=(time:unknown):number=>{
 if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new CampaignRedirectPolicyError('Khung giờ phải có định dạng HH:mm.');
 return Number(time.slice(0,2))*60+Number(time.slice(3));
};
const contains=(start:number,end:number,time:number)=>start<end?time>=start&&time<end:time>=start||time<end;
/** Validate without requesting any configured destination. Schedule timezone is Vietnam (UTC+7). */
export function validateCampaignRedirectPolicy(input:unknown):CampaignRedirectPolicy|null {
 if(input===null||input===undefined)return null;
 const p=input as CampaignRedirectPolicy;
 if(!p||p.version!==1||!['rotation','schedule'].includes(p.mode)||!Array.isArray(p.targets)||p.targets.length<1||p.targets.length>3)throw new CampaignRedirectPolicyError('Chọn từ 1 đến 3 URL và chế độ chuyển hướng hợp lệ.');
 const ids=new Set<string>();const ranges:Array<[number,number]>=[];
 const targets=p.targets.map(t=>{
  if(!t||typeof t.id!=='string'||!/^[a-zA-Z\d_-]{1,100}$/.test(t.id)||ids.has(t.id))throw new CampaignRedirectPolicyError('Định danh URL không hợp lệ hoặc bị trùng.');
  ids.add(t.id);const url=normalizeRedirectUrl(t.url);
  if(!url||new URL(url).username||new URL(url).password)throw new CampaignRedirectPolicyError('Redirect URL không hợp lệ.');
  if(p.mode==='rotation'){if(t.startTime!==undefined||t.endTime!==undefined)throw new CampaignRedirectPolicyError('Chế độ luân phiên không dùng khung giờ.');return {id:t.id,url};}
  const start=minute(t.startTime),end=minute(t.endTime);
  if(start===end||ranges.some(([s,e])=>Array.from({length:1440},(_,m)=>m).some(m=>contains(start,end,m)&&contains(s,e,m))))throw new CampaignRedirectPolicyError('Các khung giờ chuyển hướng không được trùng nhau.');
  ranges.push([start,end]);return {id:t.id,url,startTime:t.startTime!,endTime:t.endTime!};
 });
 return {version:1,mode:p.mode,targets};
}
export function selectCampaignRedirect(policy:CampaignRedirectPolicy,sequence:number,at:Date,fallback:string):string {
 if(policy.mode==='rotation')return policy.targets[sequence%policy.targets.length].url;
 const vietnamMinute=(at.getUTCHours()*60+at.getUTCMinutes()+420)%1440;
 return policy.targets.find(t=>contains(minute(t.startTime),minute(t.endTime),vietnamMinute))?.url||policy.targets[0].url;
}
