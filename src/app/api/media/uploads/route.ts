import { NextRequest, NextResponse } from 'next/server';
import { getIdentity, withPermission } from '@/lib/api-access';
import { initUpload } from '@/lib/media-upload-service';
export const runtime='nodejs';
export const POST=withPermission('operate',async(req:NextRequest)=>NextResponse.json({success:true,...await initUpload((await getIdentity(req)).id,await req.json())}));
