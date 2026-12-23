import {randomUUID} from 'node:crypto';
import {NextResponse} from 'next/server';
import bcrypt from 'bcryptjs';
import {getIdentity,withPermission,AccessError} from '@/lib/api-access';
import {prisma} from '@/lib/prisma';
import {redis} from '@/lib/redis';
import {signToken} from '@/lib/auth';
import {applySessionCookies,initSessionActivity,persistentSessionEnabled,signRefreshToken} from '@/lib/admin-session';
import {adminLoginSource,consumeAdminLoginAttempt} from '@/lib/auth-rate-limit';
import {adminMfaAvailable,beginAdminMfa,enableAdminMfa,verifyAdminMfa,disableAdminMfa,regenerateAdminRecoveryCodes,readAdminMfa} from '@/lib/admin-mfa';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
export const GET=withPermission('read',async req=>{const user=await getIdentity(req),record=await readAdminMfa(user.id);return NextResponse.json({success:true,data:{available:adminMfaAvailable(),enabled:record?.enabled===true,remainingRecoveryCodes:record?.enabled?record.recoveryHashes.length:0,totalRecoveryCodes:8}},{headers});});
export const POST=withPermission('read',async req=>{
 const user=await getIdentity(req),body=await req.json();
 if(!body||!['begin','enable','disable','regenerate'].includes(body.action)||typeof body.password!=='string'||!body.password||body.password.length>1024)throw new AccessError(400,'Vui lòng nhập mật khẩu hiện tại.');
 const budget=await consumeAdminLoginAttempt(user.username,adminLoginSource(req),redis,{prefix:'auth:mfa:settings:'});
 if(!budget.allowed)return NextResponse.json({success:false,error:'Vui lòng thử lại sau.'},{status:budget.unavailable?503:429,headers:{...headers,'Retry-After':String(budget.retryAfter)}});
 const account=await prisma.admin.findUnique({where:{id:user.id}});if(!account||account.disabled||!await bcrypt.compare(body.password,account.password))throw new AccessError(401,'Mật khẩu không chính xác.');
 if(body.action==='begin'){
  if(!adminMfaAvailable())throw new AccessError(404,'Chức năng xác thực hai bước chưa được bật.');
  try{return NextResponse.json({success:true,data:await beginAdminMfa(user.id,user.username)},{headers});}catch{throw new AccessError(409,'Không thể bắt đầu thiết lập MFA. Kiểm tra trạng thái tài khoản.');}
 }
 let generation:string,data:Record<string,unknown>={};
 try{
  if(body.action==='enable'){const result=await enableAdminMfa(user.id,body.code);generation=result.generation;data={recoveryCodes:result.recoveryCodes,remainingRecoveryCodes:result.recoveryCodes.length,totalRecoveryCodes:8};}
  else if(body.action==='regenerate'){const result=await regenerateAdminRecoveryCodes(user.id,body.code);generation=result.generation;data={recoveryCodes:result.recoveryCodes,remainingRecoveryCodes:result.recoveryCodes.length,totalRecoveryCodes:8};}
  else{const record=await readAdminMfa(user.id),verified=await verifyAdminMfa(user.id,body.code,record?.generation);if(!verified)throw Error();await disableAdminMfa(user.id,verified);generation=(await readAdminMfa(user.id))!.generation;}
 }catch{throw new AccessError(400,'Mã xác minh không hợp lệ hoặc đã sử dụng.');}
 const claims={id:user.id,username:user.username,role:user.role,tv:account.tokenVersion,mfaGeneration:generation};
 const token=signToken(claims);
 const refreshToken=persistentSessionEnabled()?signRefreshToken({...claims,sid:randomUUID()}):null;
 await initSessionActivity(token,user.role);
 const response=NextResponse.json({success:true,data:{...data,token,username:user.username,role:user.role,enabled:body.action!=='disable'}},{headers});
 applySessionCookies(response,token,refreshToken);return response;
});
