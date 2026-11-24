import {resolveSsidPortalDefaults,type SsidPortalDefaults} from './ssid-portal-defaults';
import {assertPortalOriginReady} from './portal-origin-readiness';
import {createHash, randomUUID} from 'node:crypto';
import {isGatewaySsid} from './hotspot-gateway';
import {isIP} from 'node:net';
import {Prisma} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {redactSecrets} from './secrets';
import {normalizeRedirectUrl} from '@/lib/redirect-url';
import type {UnifiClient} from '@/lib/unifi';
import type {UnifiSsidRequest} from '@/types/unifi';
import type {ResolvedConnection} from './connections';
import {ensureCampaignPortal} from './campaign-portal-setup';
import {syncPortalWalledGarden} from './portal-walled-garden-sync';
import {CampaignHotspotError, guestFlag, hotspotOwnershipKey, isOpenWlan, matchCampaign, parseHotspotOwnership, type Wlan} from './campaign-hotspot-policy';

interface Operation {version:1; fingerprint:string; requestId:string; campaignId:string; wlanConfId?:string; attempted:boolean; previousIds:string[]; status:'pending'|'ready'|'failed'; message?:string;diagnostic?:string;resolved?:SsidPortalDefaults}
export interface SsidPortalResult {data:Wlan|null;portal:{status:'ready'|'pending'|'failed';campaignId:string;wlanConfId?:string;requestId:string;message?:string}}
/** Caller must hold the campaign-hotspot lease for the entire operation. Only WLAN and guest portal fields are written. */
export async function createPortalSsid(input:{body:Record<string,any>;client:UnifiClient;connection:ResolvedConnection;assertLease:()=>Promise<void>;progress?:(value:unknown)=>Promise<void>}):Promise<SsidPortalResult>{
 const {body,client,connection,assertLease}=input;
 const site=client.getSiteId();
 if(process.env.CAMPAIGN_HOTSPOT_ENABLED!=='true')throw new CampaignHotspotError('Chức năng Portal website chưa được bật',400);
 if(!connection.isDefault||site!==(connection.config.site||process.env.UNIFI_SITE||'default'))throw new CampaignHotspotError('Portal website chỉ hỗ trợ kết nối UniFi và site mặc định',400);
 const portal=body.portal;
 if(!portal||portal.enabled!==true)throw new CampaignHotspotError('Chọn một mẫu website đã xuất bản',400);
 const name=typeof body.name==='string'?body.name.trim():'';
 if(!name||Buffer.byteLength(name,'utf8')>32||/[\u0000-\u001f\u007f]/.test(name))throw new CampaignHotspotError('Tên SSID phải có độ dài từ 1 đến 32 byte',400);
 // MikroTik Hotspot SSIDs are gated by the router; a UniFi guest portal on top would double-gate them.
 if(isGatewaySsid(name))throw new CampaignHotspotError('SSID này đang chạy qua MikroTik Hotspot; không bật UniFi Portal cho SSID này.',400);
 if((body.security!==undefined&&body.security!=='open')||body.wpa3Transition===true||['passphrase','password','x_passphrase','wpaPsk','radius_secret'].some(k=>!!body[k]))throw new CampaignHotspotError('Portal website yêu cầu mạng mở, không đặt mật khẩu',400);
 for(const key of ['hideSsid','vlanEnabled','isolateClients','enabled','isGuest'] as const)if(body[key]!==undefined&&typeof body[key]!=='boolean')throw new CampaignHotspotError('Cấu hình bật/tắt SSID không hợp lệ',400);
 if(body.vlanEnabled===true&&(!Number.isInteger(body.vlanId)||body.vlanId<1||body.vlanId>4094))throw new CampaignHotspotError('VLAN phải là số nguyên từ 1 đến 4094',400);
 if(body.vlanId!==undefined&&(!Number.isInteger(body.vlanId)||body.vlanId<1||body.vlanId>4094))throw new CampaignHotspotError('VLAN phải là số nguyên từ 1 đến 4094',400);
 if(body.wlanBand!==undefined&&!['2g','5g','6g','both'].includes(body.wlanBand))throw new CampaignHotspotError('Băng tần WiFi không hợp lệ',400);
 const validId=(value:unknown)=>typeof value==='string'&&/^[a-zA-Z\d_-]{1,100}$/.test(value);
 if(body.userGroupId!==undefined&&!validId(body.userGroupId))throw new CampaignHotspotError('Nhóm người dùng UniFi không hợp lệ',400);
 if(body.apGroupIds!==undefined&&(!Array.isArray(body.apGroupIds)||body.apGroupIds.length>100||body.apGroupIds.some((id:unknown)=>!validId(id))))throw new CampaignHotspotError('Nhóm điểm phát UniFi không hợp lệ',400);
 if(portal.campaignName!==undefined&&(typeof portal.campaignName!=='string'||!portal.campaignName.trim()||portal.campaignName.length>200))throw new CampaignHotspotError('Tên chiến dịch phải có từ 1 đến 200 ký tự',400);
 if(portal.requestId!==undefined&&(typeof portal.requestId!=='string'||!/^[a-zA-Z\d_-]{1,100}$/.test(portal.requestId)))throw new CampaignHotspotError('Mã yêu cầu tạo Portal không hợp lệ',400);
 const key=`ssidPortal:create:${connection.id}:${site}:${createHash('sha256').update(name).digest('hex')}`;
 let state=(await prisma.systemSetting.findUnique({where:{key}}))?.value as unknown as Operation|undefined;
 if(state&&(state.version!==1||!Array.isArray(state.previousIds)||!state.campaignId||!state.requestId||typeof state.attempted!=='boolean'))throw new CampaignHotspotError('Dữ liệu tạo Portal không hợp lệ; cần quản trị viên kiểm tra',409);
 const resolved=await resolveSsidPortalDefaults({portal,site,snapshot:state?.resolved,campaignId:state?.campaignId});
 const redirectUrl=resolved.redirectUrl;
 const server=process.env.UNIFI_PORTAL_SERVER,origin=process.env.NEXT_PUBLIC_APP_URL;
 if(!server||isIP(server)!==4||!origin)throw new CampaignHotspotError('Máy chủ Portal bên ngoài chưa được cấu hình',400);
 const url=new URL(origin);if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new CampaignHotspotError('Địa chỉ HTTPS của Portal bên ngoài không hợp lệ',400);
 const template=await prisma.template.findUnique({where:{id:resolved.templateId},include:{publishedRevision:true}});
 if(!template?.publishedRevisionId||!template.publishedRevision)throw new CampaignHotspotError('Xuất bản mẫu website đã chọn trước khi tạo SSID này',400);
 // Explicit allowlist: never forward arbitrary controller fields from the request.
 const config:UnifiSsidRequest={name,security:'open',enabled:false,isGuest:false};
 for(const key of ['hideSsid','vlanId','vlanEnabled','userGroupId','isolateClients','wlanBand','apGroupIds'] as const)if(body[key]!==undefined)(config as any)[key]=body[key];
 const fingerprint=createHash('sha256').update(JSON.stringify({config,templateId:resolved.templateId,redirectUrl,campaignName:portal.campaignName||name})).digest('hex');
 if(state&&state.fingerprint!==fingerprint){
  const legacyFingerprint=createHash('sha256').update(JSON.stringify({config,templateId:portal.templateId??resolved.templateId,redirectUrl:normalizeRedirectUrl(portal.redirectUrl??redirectUrl),campaignName:portal.campaignName||name})).digest('hex');
  if(state.resolved||state.fingerprint!==legacyFingerprint)throw new CampaignHotspotError('SSID này đang có yêu cầu tạo Portal với cấu hình khác; hãy khôi phục yêu cầu đó trước',409);
  state.fingerprint=fingerprint;
 }
 const ownershipKey=hotspotOwnershipKey(connection.id,site);
 const stored=await prisma.systemSetting.findUnique({where:{key:ownershipKey}});
 let ownership=stored?parseHotspotOwnership(stored.value):{version:1 as const,connectionId:connection.id,site,wlans:[]};
 if(!ownership||ownership.connectionId!==connection.id||ownership.site!==site)throw new CampaignHotspotError('Dữ liệu quản lý Portal của chiến dịch không hợp lệ',409);
 const read=async():Promise<Wlan[]>=>{const response=await client.siteRequest('rest/wlanconf');if(!Array.isArray(response?.data)||response.data.some((w:any)=>!w||typeof w._id!=='string'||!/^[a-zA-Z\d_-]{1,100}$/.test(w._id)))throw Error('Không đọc được cấu hình SSID hợp lệ từ UniFi');return response.data;};
 let rows=await read();
 if(rows.some(w=>guestFlag(w)&&w._id!==state?.wlanConfId&&!ownership!.wlans.some(o=>o.wlanId===w._id)))throw new CampaignHotspotError('Một SSID khách khác đang dùng Portal của site này. Hãy xử lý cấu hình đó trước khi bật Portal website.',409);
 const named=rows.filter(w=>String(w.name||w.ssid||'').trim()===name);
 if(!state&&named.length)throw new CampaignHotspotError('SSID này đã tồn tại; hãy chọn tên khác',409);
 if(!state)state={version:1,fingerprint,requestId:typeof portal.requestId==='string'?portal.requestId:randomUUID(),campaignId:randomUUID(),attempted:false,previousIds:rows.map(w=>w._id),status:'pending'};
 state.resolved=resolved;
 const save=async()=>{await assertLease();const value=state as unknown as Prisma.InputJsonValue;await prisma.systemSetting.upsert({where:{key},create:{key,value},update:{value}});await input.progress?.({operationKey:key,...state});};
 const result=(data:Wlan|null):SsidPortalResult=>({data,portal:{status:state!.status,campaignId:state!.campaignId,wlanConfId:state!.wlanConfId,requestId:state!.requestId,message:state!.message}});
 const write=async(patch:Record<string,unknown>)=>{await assertLease();const response=await client.siteRequest(`rest/wlanconf/${state!.wlanConfId}`,'PUT',patch);if(response?.meta?.rc!=='ok')throw Error('UniFi từ chối cập nhật SSID');};
 await save();
 try{
  if(!state.wlanConfId&&state.attempted){
   const recovered=named.filter(w=>!state!.previousIds.includes(w._id)&&w.enabled===false&&!guestFlag(w)&&isOpenWlan({...w,enabled:true}));
   if(recovered.length!==1)throw Error('Chưa xác định được kết quả tạo SSID trước đó. Hãy kiểm tra SSID đang tắt trước khi thử lại; hệ thống không tạo bản trùng.');
   state.wlanConfId=recovered[0]._id;await save();
  }
  if(!state.wlanConfId){
   state.attempted=true;await save();await assertLease();
   const created=await client.createSsid(config);if(!created?._id)throw Error('UniFi không trả về mã SSID đã tạo');
   state.wlanConfId=created._id;await save();
  }
  rows=await read();let wlan=rows.find(w=>w._id===state!.wlanConfId);
  if(!wlan||String(wlan.name||wlan.ssid||'').trim()!==name||!isOpenWlan({...wlan,enabled:true}))throw Error('Cấu hình bảo mật hoặc mã SSID đọc lại không khớp');
  if(state.status==='ready'&&wlan.enabled===true&&wlan.is_guest===true&&ownership.wlans.some(w=>w.wlanId===state!.wlanConfId)){
   const now=new Date();
   const campaigns=await prisma.campaign.findMany({where:{active:true,startTime:{lte:now},endTime:{gt:now}},include:{template:{include:{publishedRevision:true}}}});
   const response=await client.siteRequest('get/setting');const settings=response?.data?.filter((row:any)=>row.key==='guest_access');
   const current=Array.isArray(settings)&&settings.length===1?settings[0]:null;
   const allowed=current?Object.entries(current).filter(([key])=>/^allowed_subnet_\d+$/.test(key)).map(([,value])=>value):[];
   if(matchCampaign(wlan,rows,campaigns,site,now,site)?.id===state.campaignId&&current?.portal_enabled===true&&current.auth==='custom'&&current.custom_ip===server&&allowed.includes(url.hostname)&&(allowed.includes(server)||allowed.includes(server+'/32'))){
    try{
     await syncPortalWalledGarden(ownershipKey,client,assertLease);await assertPortalOriginReady();
    }catch(error){
     // The saved WLAN, guest policy and campaign still match. A transient probe
     // failure on an idempotent retry must not interrupt existing associations.
     state.diagnostic=redactSecrets(error instanceof Error?error.message:String(error));
     await save().catch(()=>{});
     const response=result(wlan);
     return {...response,portal:{...response.portal,status:'pending',message:'SSID hiện có vẫn được giữ phát sóng với cấu hình Portal đã xác nhận. Chưa kiểm tra lại được DNS hoặc HTTPS của website; hãy kiểm tra dịch vụ và thử lưu lại cùng cấu hình.'}};
    }
    if(state.diagnostic){delete state.diagnostic;await save().catch(()=>{});}
    return result(wlan);
   }
  }
  state.status='pending';delete state.message;await save();
  // Retries reverify the whole pipeline under the same lease before restoring broadcast.
  if(wlan.enabled!==false){await write({enabled:false});wlan=(await read()).find(w=>w._id===state!.wlanConfId);if(wlan?.enabled!==false)throw Error('Chưa xác nhận được SSID đã tắt phát sóng');}
  const now=new Date();
  await assertLease();await prisma.campaign.upsert({where:{id:state.campaignId},create:{id:state.campaignId,name:portal.campaignName||name,ssid:name,templateId:template.id,startTime:now,endTime:new Date('2099-12-31T23:59:59Z'),active:true,portalEnabled:true,redirectUrl,unifiSite:site,wlanConfId:state.wlanConfId},update:{}});
  const campaigns=await prisma.campaign.findMany({where:{active:true,startTime:{lte:now},endTime:{gt:now}},include:{template:{include:{publishedRevision:true}}}});
  rows=(await read()).map(w=>w._id===state!.wlanConfId?{...w,enabled:true}:w);
  if(matchCampaign(rows.find(w=>w._id===state!.wlanConfId)!,rows,campaigns,site,now,site)?.id!==state.campaignId)throw Error('Không tìm thấy chiến dịch Portal duy nhất cho SSID này');
  const setup=await ensureCampaignPortal({client,site,defaultSite:site,wlans:rows,campaigns,owned:ownership.wlans,now,assertLease,explicitManagedSetup:true});
  if(!setup.ready)throw Error(`Portal bên ngoài chưa sẵn sàng (${setup.reason})`);
  await syncPortalWalledGarden(ownershipKey,client,assertLease);
  await assertPortalOriginReady();
  if(!ownership.wlans.some(w=>w.wlanId===state!.wlanConfId)){
   ownership.wlans.push({wlanId:state.wlanConfId,originalGuest:false});await assertLease();const value=ownership as unknown as Prisma.InputJsonValue;await prisma.systemSetting.upsert({where:{key:ownershipKey},create:{key:ownershipKey,value},update:{value}});
  }
  await write({is_guest:true});wlan=(await read()).find(w=>w._id===state!.wlanConfId);
  if(wlan?.is_guest!==true||wlan.enabled!==false||!isOpenWlan({...wlan,enabled:true}))throw Error('Cấu hình mạng khách đọc lại không khớp');
  await write({enabled:true});wlan=(await read()).find(w=>w._id===state!.wlanConfId);
  if(!wlan||wlan.is_guest!==true||!isOpenWlan(wlan))throw Error('Chưa xác nhận được trạng thái phát sóng và bảo mật của SSID');
  state.status='ready';delete state.message;delete state.diagnostic;await save();return result(wlan);
 }catch(error){
  state.diagnostic=redactSecrets(error instanceof Error?error.message:String(error));
  state.status='failed';state.message=error instanceof CampaignHotspotError?error.message:'Không thể hoàn tất cấu hình Portal website. SSID được giữ tắt; hãy kiểm tra kết nối UniFi, DNS, HTTPS và danh sách truy cập Portal rồi thử lưu lại cùng cấu hình.';
  if(state.wlanConfId)try{const wlan=(await read()).find(w=>w._id===state!.wlanConfId);if(wlan?.enabled!==false)await write({enabled:false});if((await read()).find(w=>w._id===state!.wlanConfId)?.enabled!==false)throw Error('Chưa xác nhận được trạng thái tắt phát sóng');}catch{state.status='pending';state.message+=' Chưa xác nhận được SSID đã tắt phát sóng; hãy kiểm tra SSID ngay.';}
  await save();return result((await read().catch(()=>[])).find(w=>w._id===state!.wlanConfId)||null);
 }
}
