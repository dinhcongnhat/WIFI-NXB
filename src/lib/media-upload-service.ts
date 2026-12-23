import { randomUUID } from 'node:crypto';
import { CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand, HeadObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { prisma } from './prisma';
import { s3Client, BUCKET } from './minio';
import { AccessError } from './api-access';
import { mediaUrl } from './media';
import { validateUploadInput, sniffMedia, expectedPartSize, verifyChecksum, PART_SIZE, UPLOAD_TTL, IMAGE_LIMIT } from './media-upload-policy';
import type { MediaUploadSession } from '@prisma/client';

export async function ownedUpload(id:string,ownerId:string) {
  const session=await prisma.mediaUploadSession.findFirst({where:{id,ownerId},include:{parts:{orderBy:{number:'asc'}}}});
  if(!session)throw new AccessError(404,'Upload not found');
  return session;
}
export function uploadStatus(session:MediaUploadSession & {parts?:{number:number;size:number;checksum:string}[]}) {
  return {id:session.id,status:session.status,name:session.name,size:session.size,type:session.type,partSize:PART_SIZE,parts:session.parts?.map(({number,size,checksum})=>({number,size,checksum})),error:session.error,expiresAt:session.expiresAt.toISOString(),
    data:session.status==='ready'&&session.outputKey?{key:session.outputKey,url:mediaUrl(session.outputKey),name:session.name,type:session.type,size:Number((session.metadata as Record<string,unknown>)?.size)||session.size,folderId:session.folderId,lastModified:session.updatedAt.toISOString(),thumbnail:session.thumbnailKey?mediaUrl(session.thumbnailKey):null,metadata:session.metadata}:undefined};
}
export async function initUpload(ownerId:string,input:Parameters<typeof validateUploadInput>[0]) {
  let clean: ReturnType<typeof validateUploadInput>;
  try { clean = validateUploadInput(input); }
  catch { throw new AccessError(400, 'Tệp không hợp lệ. Ảnh tối đa 50 MB, video tối đa 1 GB.'); }
  const id=randomUUID();const incomingKey=`incoming/${ownerId}/${id}`;
  const count=await prisma.mediaUploadSession.count({where:{ownerId,status:{in:['uploading','completing','queued','processing']},expiresAt:{gt:new Date()}}});
  if(count>=10)throw new AccessError(429,'Too many active uploads');
  const created=await s3Client.send(new CreateMultipartUploadCommand({Bucket:BUCKET,Key:incomingKey,ContentType:'application/octet-stream'}));
  if(!created.UploadId)throw new Error('Storage did not create multipart upload');
  try{return uploadStatus(await prisma.mediaUploadSession.create({data:{id,ownerId,...clean,incomingKey,multipartId:created.UploadId,expiresAt:new Date(Date.now()+UPLOAD_TTL)}}));}
  catch(error){await s3Client.send(new AbortMultipartUploadCommand({Bucket:BUCKET,Key:incomingKey,UploadId:created.UploadId})).catch(()=>{});throw error;}
}
export async function saveUploadPart(ownerId:string,id:string,number:number,bytes:Buffer,checksum:string) {
  const session=await ownedUpload(id,ownerId);
  if(session.expiresAt.getTime()<Date.now())throw new AccessError(410,'Upload expired');
  if(bytes.length!==expectedPartSize(session.size,number)||!verifyChecksum(bytes,checksum))throw new AccessError(400,'Part length or checksum mismatch');
  if (number === 1) {
    let detected: ReturnType<typeof sniffMedia>;
    try { detected = sniffMedia(bytes); }
    catch { throw new AccessError(415, 'Không nhận diện được định dạng ảnh hoặc video.'); }
    if (detected.type !== session.type || (detected.type === 'image' && session.size > IMAGE_LIMIT))
      throw new AccessError(415, 'Nội dung tệp không khớp với định dạng đã chọn.');
  }
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    const current=await tx.mediaUploadSession.findUniqueOrThrow({where:{id}});
    if(current.status!=='uploading')throw new AccessError(409,'Upload is no longer accepting parts');
    const existing=await tx.mediaUploadPart.findUnique({where:{sessionId_number:{sessionId:id,number}}});
    if(existing){if(existing.checksum!==checksum)throw new AccessError(409,'Part already exists with different bytes');return {number,size:existing.size,checksum};}
    const result=await s3Client.send(new UploadPartCommand({Bucket:BUCKET,Key:session.incomingKey,UploadId:session.multipartId,PartNumber:number,Body:bytes,ContentLength:bytes.length}));
    if(!result.ETag)throw new Error('Storage did not return an ETag');
    await tx.mediaUploadPart.create({data:{sessionId:id,number,size:bytes.length,checksum,etag:result.ETag}});
    return {number,size:bytes.length,checksum};
  },{timeout:60_000});
}
export async function completeUpload(ownerId:string,id:string) {
  let session=await ownedUpload(id,ownerId);
  if(['ready','queued','processing'].includes(session.status))return uploadStatus(session);
  if(session.expiresAt.getTime()<Date.now())throw new AccessError(410,'Upload expired');
  if(!['uploading','completing'].includes(session.status))throw new AccessError(409,'Cannot complete this upload');
  await prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    session=await tx.mediaUploadSession.findUniqueOrThrow({where:{id},include:{parts:{orderBy:{number:'asc'}}}});
    if(!['uploading','completing'].includes(session.status))throw new AccessError(409,'Upload changed state');
    if(session.parts.length!==Math.ceil(session.size/PART_SIZE)||session.parts.some((part,i)=>part.number!==i+1||part.size!==expectedPartSize(session.size,part.number)))throw new AccessError(409,'Upload has missing parts');
    await tx.mediaUploadSession.update({where:{id},data:{status:'completing'}});
  });
  try{await s3Client.send(new CompleteMultipartUploadCommand({Bucket:BUCKET,Key:session.incomingKey,UploadId:session.multipartId,MultipartUpload:{Parts:session.parts.map(part=>({PartNumber:part.number,ETag:part.etag}))}}));}
  catch(error){const head=await s3Client.send(new HeadObjectCommand({Bucket:BUCKET,Key:session.incomingKey})).catch(()=>null);if(head?.ContentLength!==session.size)throw error;}
  const head=await s3Client.send(new HeadObjectCommand({Bucket:BUCKET,Key:session.incomingKey}));
  if(head.ContentLength!==session.size)throw new AccessError(400,'Assembled file byte length mismatch');
  await prisma.$transaction(async tx=>{
    const updated=await tx.mediaUploadSession.updateMany({where:{id,status:'completing'},data:{status:'queued',error:null}});
    if(updated.count)await tx.mediaProcessingJob.upsert({where:{sessionId:id},create:{sessionId:id},update:{status:'queued',error:null}});
  });
  return uploadStatus(await ownedUpload(id,ownerId));
}
export async function cancelUpload(ownerId:string,id:string) {
  const session=await ownedUpload(id,ownerId);
  if(session.status==='ready')throw new AccessError(409,'Ready media must be deleted from the library');
  await prisma.$transaction([prisma.mediaUploadSession.update({where:{id},data:{status:'cancelled'}}),prisma.mediaProcessingJob.updateMany({where:{sessionId:id},data:{status:'cancelled',leaseOwner:null,leaseUntil:null}})]);
  await s3Client.send(new AbortMultipartUploadCommand({Bucket:BUCKET,Key:session.incomingKey,UploadId:session.multipartId})).catch(()=>{});
  await s3Client.send(new DeleteObjectCommand({Bucket:BUCKET,Key:session.incomingKey})).catch(()=>{});
  return {id,status:'cancelled'};
}
export async function retryUpload(ownerId:string,id:string) {
  const session=await ownedUpload(id,ownerId);
  if(session.status==='completing')return completeUpload(ownerId,id);
  if(session.status==='failed'){
    if(session.expiresAt.getTime()<Date.now())throw new AccessError(410,'Upload expired; select the file again');
    await prisma.$transaction([prisma.mediaUploadSession.updateMany({where:{id,status:'failed'},data:{status:'queued',error:null}}),prisma.mediaProcessingJob.updateMany({where:{sessionId:id,status:'failed'},data:{status:'queued',error:null,leaseOwner:null,leaseUntil:null}})]);
  }
  return uploadStatus(await ownedUpload(id,ownerId));
}
