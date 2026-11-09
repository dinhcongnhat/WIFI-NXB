import {prisma} from '@/lib/prisma';
import {normalizeRedirectUrl} from '@/lib/redirect-url';
import {CampaignHotspotError} from './campaign-hotspot-policy';
export interface SsidPortalDefaults {templateId:string;redirectUrl:string}
const HOMEPAGE='https://www.nxbctqg.org.vn/';
function websiteRedirect(value:unknown):string|null{
 const normalized=normalizeRedirectUrl(value);if(!normalized)return null;
 const url=new URL(normalized);if(url.username||url.password)return null;
 if(url.hostname==='solutionai.com.vn'){url.protocol='https:';url.hostname='wifi.nxbctqg.net';url.port='';}
 const internal=new Set(['solutionai.com.vn','wifi.nxbctqg.net']);try{if(process.env.NEXT_PUBLIC_APP_URL)internal.add(new URL(process.env.NEXT_PUBLIC_APP_URL).hostname);}catch{}
 if(internal.has(url.hostname)&&/^\/portal(?:\/|$)/.test(url.pathname))return null;
 return url.toString();
}
/** Resolve server defaults once; callers persist the snapshot before any controller mutation. */
export async function resolveSsidPortalDefaults(input:{portal:Record<string,unknown>;site:string;snapshot?:SsidPortalDefaults;campaignId?:string}):Promise<SsidPortalDefaults>{
 const {portal,site,snapshot}=input;
 const hasTemplate=Object.hasOwn(portal,'templateId'),hasRedirect=Object.hasOwn(portal,'redirectUrl');
 if(hasTemplate&&(typeof portal.templateId!=='string'||!portal.templateId.trim()))throw new CampaignHotspotError('Mẫu website được chỉ định không hợp lệ',400);
 const explicitRedirect=hasRedirect?websiteRedirect(portal.redirectUrl):null;
 if(hasRedirect&&!explicitRedirect)throw new CampaignHotspotError('Địa chỉ chuyển hướng không hợp lệ hoặc quay lại trang Portal',400);
 let templateId=hasTemplate?portal.templateId as string:snapshot?.templateId;
 let redirectUrl=hasRedirect?explicitRedirect:snapshot?.redirectUrl;
 if(snapshot&&(!snapshot.templateId||!websiteRedirect(snapshot.redirectUrl)))throw new CampaignHotspotError('Cấu hình Portal đã lưu không hợp lệ; cần quản trị viên kiểm tra',409);
 if((!templateId||!redirectUrl)&&input.campaignId){
  const own=await prisma.campaign.findUnique({where:{id:input.campaignId}});
  if(own&&(own.unifiSite||site)===site){templateId??=own.templateId;redirectUrl??=websiteRedirect(own.redirectUrl);}
 }
 if(!templateId||!redirectUrl){
  const now=new Date();
  const source=await prisma.campaign.findFirst({where:{active:true,portalEnabled:true,startTime:{lte:now},endTime:{gt:now},...(site==='default'?{OR:[{unifiSite:site},{unifiSite:null}]}:{unifiSite:site}),template:{publishedRevisionId:{not:null}}},orderBy:[{updatedAt:'desc'},{id:'desc'}]});
  if(source){templateId??=source.templateId;redirectUrl??=websiteRedirect(source.redirectUrl);}
 }
 if(!templateId){const latest=await prisma.template.findFirst({where:{publishedRevisionId:{not:null}},orderBy:[{publishedRevision:{createdAt:'desc'}},{id:'desc'}]});templateId=latest?.id;}
 if(!templateId)throw new CampaignHotspotError('Chưa có mẫu website đã xuất bản để tạo Portal. Hãy xuất bản mẫu website trước.',400);
 return {templateId,redirectUrl:redirectUrl||HOMEPAGE};
}
