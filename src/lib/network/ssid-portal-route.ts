import {randomUUID} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import {getIdentity} from '@/lib/api-access';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {getUnifiClientFromRequest} from '@/lib/settings';
import {resolveConnection} from './connections';
import {redactSecrets} from './secrets';
import {CampaignHotspotError} from './campaign-hotspot-policy';
import {createPortalSsid} from './ssid-portal';
const LOCK='campaign-hotspot:lock',LEASE_MS=60000;
const RENEW="if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) else return 0 end";
const RELEASE="if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
/** A managed create has several independent readbacks; generic legacy create verification cannot verify its safety. */
export async function handlePortalSsidCreate(req:NextRequest,body:Record<string,any>):Promise<Response>{
 const token=randomUUID();let lease=false,lost=false,auditId:string|undefined;let recovery:Record<string,unknown>={};let heartbeat:ReturnType<typeof setInterval>|undefined;
 const assertLease=async()=>{if(lost||Number(await redis.eval(RENEW,1,LOCK,token,LEASE_MS))!==1){lost=true;throw Error('Mất khóa cấu hình Portal; hãy thử lại yêu cầu tạo đã lưu');}};
 try{
  lease=(await redis.set(LOCK,token,'PX',LEASE_MS,'NX'))==='OK';
  if(!lease)return NextResponse.json({success:false,error:'Hệ thống đang cập nhật Portal. Hãy thử lưu lại SSID sau giây lát.',portal:{status:'pending'}},{status:409});
  heartbeat=setInterval(()=>{void assertLease().catch(()=>{lost=true;});},15000);heartbeat.unref?.();
  const connection=await resolveConnection('UNIFI',req);const actor=await getIdentity(req);
  const audit=await prisma.auditLog.create({data:{actorId:actor.id,actorName:actor.username,action:'unifi.create-website-portal',connectionId:connection.id,before:{name:body.name,templateId:body.portal?.templateId},status:'applying'}});auditId=audit.id;
  const client=await getUnifiClientFromRequest(req);await client.login();
  const result=await createPortalSsid({body,client,connection,assertLease,progress:async value=>{const state=value as Record<string,unknown>;recovery={campaignId:state.campaignId,wlanConfId:state.wlanConfId,requestId:state.requestId};await prisma.auditLog.update({where:{id:auditId},data:{after:redactSecrets(value) as any}});}});
  const ready=result.portal.status==='ready';const status=ready?'verified':result.portal.status==='pending'?'uncertain':'failed';
  await prisma.auditLog.update({where:{id:auditId},data:{status,deviceId:result.portal.wlanConfId,after:redactSecrets(result) as any}});
  return NextResponse.json({success:ready,...result,...(!ready?{error:result.portal.message}:{}),status,auditId},{status:ready?200:409});
 }catch(error){
  const message=error instanceof CampaignHotspotError?error.message:'Không thể hoàn tất cấu hình Portal website. Hãy thử lại với cùng cấu hình SSID và kiểm tra nhật ký.';
  if(auditId)await prisma.auditLog.update({where:{id:auditId},data:{status:lost?'uncertain':'failed',error:redactSecrets(error instanceof Error?error.message:String(error))}}).catch(()=>{});
  return NextResponse.json({success:false,error:message,...(auditId?{auditId}:{}),portal:{...recovery,status:lost?'pending':'failed',message}},{status:error instanceof CampaignHotspotError?error.status:500});
 }finally{
  if(heartbeat)clearInterval(heartbeat);
  if(lease)await redis.eval(RELEASE,1,LOCK,token).catch(()=>{});
 }
}
