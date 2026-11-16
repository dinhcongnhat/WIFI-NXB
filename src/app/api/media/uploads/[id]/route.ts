import { NextRequest, NextResponse } from 'next/server';
import { AccessError, getIdentity, withPermission } from '@/lib/api-access';
import { ownedUpload, uploadStatus, completeUpload, cancelUpload, retryUpload } from '@/lib/media-upload-service';
type Context={params:Promise<{id:string}>};
export const runtime='nodejs';
export const GET=withPermission('operate',async(req:NextRequest,context:Context)=>NextResponse.json({success:true,...uploadStatus(await ownedUpload((await context.params).id,(await getIdentity(req)).id))}));
export const DELETE=withPermission('operate',async(req:NextRequest,context:Context)=>NextResponse.json({success:true,...await cancelUpload((await getIdentity(req)).id,(await context.params).id)}));
export const POST=withPermission('operate',async(req:NextRequest,context:Context)=>{
 const {action}=await req.json();const id=(await context.params).id;const owner=(await getIdentity(req)).id;
 if(!['complete','retry','cancel'].includes(action))throw new AccessError(400,'Invalid upload action');
 return NextResponse.json({success:true,...await (action==='complete'?completeUpload(owner,id):action==='retry'?retryUpload(owner,id):cancelUpload(owner,id))});
});
