import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withPermission, getIdentity, AccessError } from '@/lib/api-access';
import { canAccessFeature } from '@/lib/permissions';
import { importLegacyConnection, publicConnection, saveConnection } from '@/lib/network/connections';
export const dynamic='force-dynamic';
export const GET=withPermission('read',async(req:NextRequest)=>{
  const provider=req.nextUrl.searchParams.get('provider');
  if(provider&&!['UNIFI','MIKROTIK'].includes(provider))throw new AccessError(400,'Nhà cung cấp không hợp lệ.');
  // Only the providers this account may view: UniFi and MikroTik are separate features.
  const actor=await getIdentity(req);
  const allowed=(['UNIFI','MIKROTIK'] as const).filter(p=>canAccessFeature(actor.role,actor.permissions,p==='UNIFI'?'unifi':'mikrotik','view'));
  if(provider&&!allowed.includes(provider as 'UNIFI'|'MIKROTIK'))throw new AccessError(403,'Tài khoản không có quyền xem kết nối này.');
  const warnings:string[]=[];
  if(process.env.NETWORK_CREDENTIALS_KEY)for(const p of allowed){if(!provider||p===provider)try{await importLegacyConnection(p);}catch{warnings.push(`Chưa nhập được cấu hình ${p}. Kiểm tra khóa mã hóa và cấu hình cũ.`);}}
  const rows=await prisma.networkConnection.findMany({where:{provider:provider?provider:{in:[...allowed]}},orderBy:[{provider:'asc'},{name:'asc'}]});
  const isSuperadmin=actor.role==='SUPERADMIN';
  const data=rows.map(row=>{
    const dto=publicConnection(row);
    if(isSuperadmin)return dto;
    // Non-Superadmin operators only receive safe selector metadata, never internal management URLs/usernames (F-02).
    const cfg=(dto.config&&typeof dto.config==='object'?dto.config:{}) as Record<string,unknown>;
    return {id:dto.id,provider:dto.provider,name:dto.name,isDefault:dto.isDefault,version:dto.version,status:dto.status,lastSyncAt:dto.lastSyncAt,capabilities:dto.capabilities,config:{...(cfg.site!==undefined?{site:cfg.site}:{}),...(cfg.sites!==undefined?{sites:cfg.sites}:{}),...(cfg.deviceRole!==undefined?{deviceRole:cfg.deviceRole}:{}),...(cfg.model!==undefined?{model:cfg.model}:{}),...(cfg.location!==undefined?{location:cfg.location}:{}),...(cfg.operatingSystem!==undefined?{operatingSystem:cfg.operatingSystem}:{})}};
  });
  return NextResponse.json({success:true,data,warnings,encryptionConfigured:/^[a-f\d]{64}$/i.test(process.env.NETWORK_CREDENTIALS_KEY||'')});
});
export const POST=withPermission('admin',async(req:NextRequest)=>{
  const row=await saveConnection(await req.json(),await getIdentity(req));
  return NextResponse.json({success:true,data:publicConnection(row)});
});
