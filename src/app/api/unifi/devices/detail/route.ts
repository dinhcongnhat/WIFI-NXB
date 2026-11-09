import {NextRequest,NextResponse} from 'next/server';
import {withPermission} from '@/lib/api-access';
import {unifiDeviceDetail} from '@/lib/network/unifi-device-detail';
export const dynamic='force-dynamic';
export const GET=withPermission('read',async(req:NextRequest)=>NextResponse.json({success:true,data:await unifiDeviceDetail(req)},{headers:{'Cache-Control':'private, no-store'}}));
