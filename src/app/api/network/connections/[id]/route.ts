import { NextRequest,NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withPermission,getIdentity,AccessError } from '@/lib/api-access';
import { publicConnection, saveConnection } from '@/lib/network/connections';
export const dynamic='force-dynamic';
async function updateConnection(req:NextRequest,{params: routeParams}:{params:Promise<{id:string}>},partial:boolean){
  const params = await routeParams;
  const actor=await getIdentity(req);
  const current=await prisma.networkConnection.findUnique({where:{id:params.id}});
  if(!current)throw new AccessError(404,'Kết nối không tồn tại.');
  const body=await req.json();
  if(!body||typeof body!=='object'||Array.isArray(body))throw new AccessError(400,'Dữ liệu cập nhật không hợp lệ.');
  const input=partial?{
    id:params.id,
    provider:(body.provider??current.provider) as 'UNIFI'|'MIKROTIK',
    name:typeof body.name==='string'?body.name:current.name,
    baseUrl:typeof body.baseUrl==='string'?body.baseUrl:current.baseUrl,
    username:body.username!==undefined?body.username:current.username,
    credentials:body.credentials,
    config:body.config&&typeof body.config==='object'&&!Array.isArray(body.config)?body.config:{},
    isDefault:body.isDefault!==undefined?body.isDefault:current.isDefault,
  }:{...body,id:params.id,provider:body.provider??current.provider};
  const saved=await saveConnection(input,actor);
  return NextResponse.json({success:true,data:publicConnection(saved)});
}
export const PUT=withPermission('admin',(req:NextRequest,ctx:{params:Promise<{id:string}>})=>updateConnection(req,ctx,false));
export const PATCH=withPermission('admin',(req:NextRequest,ctx:{params:Promise<{id:string}>})=>updateConnection(req,ctx,true));
export const DELETE=withPermission('admin',async(req:NextRequest,{params: routeParams}:{params:Promise<{id:string}>})=>{
  const params = await routeParams;
 const actor=await getIdentity(req);
 await prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('network-connections'))`;
  const row=await tx.networkConnection.findUnique({where:{id:params.id}});if(!row)throw new AccessError(404,'Kết nối không tồn tại.');
  const migrationKey=`networkImport:${row.provider}`;
  await tx.systemSetting.upsert({where:{key:migrationKey},create:{key:migrationKey,value:{completed:true,connectionId:row.id,deleted:true}},update:{value:{completed:true,connectionId:row.id,deleted:true}}});
  await tx.networkConnection.delete({where:{id:row.id}});
  if(row.isDefault){const next=await tx.networkConnection.findFirst({where:{provider:row.provider},orderBy:{createdAt:'asc'}});if(next)await tx.networkConnection.update({where:{id:next.id},data:{isDefault:true}});}
  await tx.auditLog.create({data:{actorId:actor.id,actorName:actor.username,action:'connection.delete',connectionId:row.id,before:publicConnection(row) as any,status:'verified'}});
 });
 return NextResponse.json({success:true});
});
