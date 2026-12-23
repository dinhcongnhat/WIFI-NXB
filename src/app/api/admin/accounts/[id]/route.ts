import { NextRequest,NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withPermission,getIdentity,AccessError } from '@/lib/api-access';
import { validateAccountDelete } from '@/lib/accounts';
export const dynamic='force-dynamic';
/** Deletes an account and its MFA state. Superadmin only; open sessions fail on their next request. */
export const DELETE=withPermission('admin',async(req:NextRequest,{params}:{params:Promise<{id:string}>})=>{
 const {id}=await params;const actor=await getIdentity(req);
 await prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-accounts'))`;
  const target=await tx.admin.findUnique({where:{id}});
  if(!target)throw new AccessError(404,'Tài khoản không tồn tại.');
  validateAccountDelete(target,await tx.admin.count({where:{role:'SUPERADMIN',disabled:false}}),actor.id);
  await tx.admin.delete({where:{id}});
  await tx.systemSetting.deleteMany({where:{key:{in:['admin:mfa:'+id,'admin:lifecycle:'+id]}}});
  await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.username,action:'account.delete',before:{id:target.id,username:target.username,role:target.role,permissions:target.permissions,disabled:target.disabled},status:'verified'}});
 });
 return NextResponse.json({success:true});
});
