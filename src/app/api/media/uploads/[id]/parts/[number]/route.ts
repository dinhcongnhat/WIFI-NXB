import { NextRequest, NextResponse } from 'next/server';
import { AccessError, getIdentity, withPermission } from '@/lib/api-access';
import { ownedUpload, saveUploadPart } from '@/lib/media-upload-service';
import { expectedPartSize, readBoundedBody } from '@/lib/media-upload-policy';
export const runtime='nodejs';
export const PUT=withPermission('operate',async(req:NextRequest,context:{params:Promise<{id:string;number:string}>})=>{
 const {id,number}=await context.params;const owner=(await getIdentity(req)).id;const session=await ownedUpload(id,owner);
 let length:number;try{length=expectedPartSize(session.size,Number(number));}catch{throw new AccessError(400,'Invalid part number');}
 if(req.headers.has('content-length')&&Number(req.headers.get('content-length'))!==length)throw new AccessError(400,'Part byte length mismatch');
 const bytes=await readBoundedBody(req.body,length).catch(()=>{throw new AccessError(400,'Part byte length mismatch');});
 return NextResponse.json({success:true,...await saveUploadPart(owner,id,Number(number),bytes,req.headers.get('x-part-sha256')||'')});
});
