import { randomUUID, createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand, AbortMultipartUploadCommand } from '@aws-sdk/client-s3';
import { prisma } from './prisma';
import { s3Client, BUCKET } from './minio';
import { normalizeMediaFile } from './media-normalization';
import { assignMediaToFolder } from './media-folders';
import type { MediaProcessingJob } from '@prisma/client';
const LEASE_MS=60_000,MAX_ATTEMPTS=3;
export async function claimMediaJob(workerId:string) {
  return prisma.$transaction(async tx=>{
    const jobs=await tx.$queryRaw<MediaProcessingJob[]>`SELECT id, session_id AS "sessionId", status, attempts FROM media_processing_jobs WHERE status = 'queued' OR (status = 'processing' AND lease_until < NOW()) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1`;
    if(!jobs.length)return null;
    // A job whose lease expired MAX_ATTEMPTS times keeps crashing the worker: fail it instead of re-claiming forever (F-154ca97439).
    if(jobs[0].status==='processing'&&jobs[0].attempts>=MAX_ATTEMPTS){
      await tx.mediaProcessingJob.update({where:{id:jobs[0].id},data:{status:'failed',error:'Worker crashed repeatedly while processing this media',leaseOwner:null,leaseUntil:null}});
      await tx.mediaUploadSession.updateMany({where:{id:jobs[0].sessionId,status:{in:['queued','processing']}},data:{status:'failed',error:'Không thể xử lý media. Vui lòng thử lại hoặc chọn file khác.'}});
      return null;
    }
    const job=await tx.mediaProcessingJob.update({where:{id:jobs[0].id},data:{status:'processing',attempts:{increment:1},leaseOwner:workerId,leaseUntil:new Date(Date.now()+LEASE_MS)}});
    const active=await tx.mediaUploadSession.updateMany({where:{id:job.sessionId,status:{in:['queued','processing']}},data:{status:'processing'}});
    if(!active.count){await tx.mediaProcessingJob.update({where:{id:job.id},data:{status:'cancelled',leaseOwner:null,leaseUntil:null}});return null;}
    return job;
  });
}
export async function processMediaJob(job:MediaProcessingJob,workerId:string) {
  const controller=new AbortController();const deadline=setTimeout(()=>controller.abort(new Error('Media processing exceeded 30 minutes')),30*60_000);
  const heartbeat=setInterval(()=>{void prisma.mediaProcessingJob.updateMany({where:{id:job.id,status:'processing',leaseOwner:workerId},data:{leaseUntil:new Date(Date.now()+LEASE_MS)}}).then(result=>{if(!result.count)controller.abort(new Error('Worker lease lost'));}).catch(()=>controller.abort(new Error('Worker lease could not be renewed')));},15_000);
  const directory=await mkdtemp(join(process.env.MEDIA_WORK_DIRECTORY||tmpdir(),'media-'));const written:string[]=[];
  try{
    const session=await prisma.mediaUploadSession.findUniqueOrThrow({where:{id:job.sessionId}});
    const incoming=await s3Client.send(new GetObjectCommand({Bucket:BUCKET,Key:session.incomingKey}));
    if(!incoming.Body)throw new Error('Incoming media is missing');
    const hash=createHash('sha256');let bytes=0;
    const counter=new Transform({transform(chunk:Buffer,_encoding,callback){bytes+=chunk.length;if(bytes>session.size)return callback(new Error('Incoming media exceeded declared bytes'));hash.update(chunk);callback(null,chunk);}});
    const source=join(directory,'source');
    await pipeline(incoming.Body instanceof Readable ? incoming.Body : Readable.fromWeb(incoming.Body.transformToWebStream() as never),counter,createWriteStream(source),{signal:controller.signal});
    if(bytes!==session.size)throw new Error('Incoming media is truncated');
    const checksum=hash.digest('hex');
    if(session.checksum&&session.checksum!==checksum)throw new Error('Source checksum mismatch');
    // Verify every durable part as well as the complete object, including S3 corruption/reassembly errors.
    const parts=await prisma.mediaUploadPart.findMany({where:{sessionId:session.id},orderBy:{number:'asc'}});
    const {open}=await import('node:fs/promises');const handle=await open(source,'r');let offset=0;
    try{for(const part of parts){const buffer=Buffer.alloc(part.size);const read=await handle.read(buffer,0,part.size,offset);if(read.bytesRead!==part.size||createHash('sha256').update(buffer).digest('hex')!==part.checksum)throw new Error('Source part checksum mismatch');offset+=part.size;}}finally{await handle.close();}
    if(offset!==bytes)throw new Error('Source part manifest mismatch');
    const result=await normalizeMediaFile(source,directory,session.type,controller.signal);
    controller.signal.throwIfAborted();
    // Include lease owner: an expired worker cannot overwrite another worker's output.
    const prefix=`${session.type==='video'?'videos':'images'}/normalized/${session.id}/${workerId}`;
    const outputKey=`${prefix}/asset.${result.extension}`;const thumbnailKey=`${prefix}/thumbnail.${session.type==='video'?'jpg':'webp'}`;
    for(const [key,path,type] of [[outputKey,result.output,result.contentType],[thumbnailKey,result.thumbnail,session.type==='video'?'image/jpeg':'image/webp']]){
      controller.signal.throwIfAborted();
      written.push(key);await s3Client.send(new PutObjectCommand({Bucket:BUCKET,Key:key,Body:createReadStream(path),ContentLength:(await stat(path)).size,ContentType:type}));
    }
    if(session.folderId)await assignMediaToFolder([outputKey],session.folderId);
    await prisma.$transaction(async tx=>{
      const owned=await tx.mediaProcessingJob.updateMany({where:{id:job.id,status:'processing',leaseOwner:workerId,leaseUntil:{gt:new Date()}},data:{status:'ready',leaseOwner:null,leaseUntil:null,error:null}});
      if(!owned.count)throw new Error('Worker lease lost before publication');
      const ready=await tx.mediaUploadSession.updateMany({where:{id:session.id,status:'processing'},data:{status:'ready',outputKey,thumbnailKey,metadata:result.metadata,checksum,error:null}});
      if(!ready.count)throw new Error('Upload cancelled before publication');
    });
    written.length=0;
    await s3Client.send(new DeleteObjectCommand({Bucket:BUCKET,Key:session.incomingKey})).catch(()=>{});
  }catch(error){
    const message=controller.signal.aborted?String(controller.signal.reason?.message||'Processing cancelled'):(error instanceof Error?error.message:'Processing failed');
    await prisma.$transaction(async tx=>{
      const owned=await tx.mediaProcessingJob.updateMany({where:{id:job.id,status:'processing',leaseOwner:workerId},data:{status:'failed',error:message.slice(0,2000),leaseOwner:null,leaseUntil:null}});
      if(owned.count)await tx.mediaUploadSession.updateMany({where:{id:job.sessionId,status:'processing'},data:{status:'failed',error:'Không thể xử lý media. Vui lòng thử lại hoặc chọn file khác.'}});
    });
  }finally{
    clearInterval(heartbeat);clearTimeout(deadline);
    for(const key of written)await s3Client.send(new DeleteObjectCommand({Bucket:BUCKET,Key:key})).catch(()=>{});
    await rm(directory,{recursive:true,force:true});
  }
}
export async function cleanupMediaUploads() {
  const stale=await prisma.mediaUploadSession.findMany({where:{expiresAt:{lt:new Date()},status:{notIn:['ready','processing']}},take:100});
  for(const session of stale){
    await s3Client.send(new AbortMultipartUploadCommand({Bucket:BUCKET,Key:session.incomingKey,UploadId:session.multipartId})).catch(()=>{});
    await s3Client.send(new DeleteObjectCommand({Bucket:BUCKET,Key:session.incomingKey}));
    await prisma.mediaUploadSession.deleteMany({where:{id:session.id,status:{notIn:['ready','processing']}}});
  }
}
export async function runMediaWorker(signal:AbortSignal) {
  const workerId=randomUUID();if(process.env.MEDIA_WORK_DIRECTORY)await mkdir(process.env.MEDIA_WORK_DIRECTORY,{recursive:true});let cleaned=0;
  while(!signal.aborted){
    try{if(Date.now()-cleaned>60*60_000){await cleanupMediaUploads();cleaned=Date.now();}const job=await claimMediaJob(workerId);if(job)await processMediaJob(job,workerId);else await new Promise(r=>setTimeout(r,2000));}
    catch(error){console.error('[media-worker]',error instanceof Error?error.message:'Worker failed');await new Promise(r=>setTimeout(r,5000));}
  }
}
