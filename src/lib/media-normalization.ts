import { spawn } from 'node:child_process';
import { open, stat } from 'node:fs/promises';
import sharp from 'sharp';
import { sniffMedia, IMAGE_LIMIT } from './media-upload-policy';

sharp.concurrency(2);
export function videoArguments(input:string,output:string,hdr:boolean) {
  const filters=[...(hdr?['zscale=t=linear:npl=100','format=gbrpf32le','zscale=p=bt709','tonemap=tonemap=hable:desat=0','zscale=t=bt709:m=bt709:r=tv']:[]),"scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",'setsar=1'];
  return ['-hide_banner','-nostdin','-y','-threads','2','-filter_threads','2','-i',input,'-map','0:v:0','-map','0:a:0?','-vf',filters.join(','),'-c:v','libx264','-preset','medium','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-ac','2','-movflags','+faststart','-map_metadata','-1',output];
}
export async function runMediaCommand(command:string,args:string[],signal?:AbortSignal) {
  return new Promise<string>((resolve,reject)=>{
    const child=spawn(command,args,{stdio:['ignore','pipe','pipe'],signal});let output='';let error='';
    child.stdout.on('data',(chunk:Buffer)=>{if(output.length<2_000_000)output+=chunk.toString();});
    child.stderr.on('data',(chunk:Buffer)=>{error=(error+chunk.toString()).slice(-8000);});
    child.on('error',reject);child.on('close',code=>code===0?resolve(output):reject(new Error(`${command} failed: ${error.slice(-2000)}`)));
  });
}
export async function normalizeMediaFile(input:string,directory:string,type:string,signal?:AbortSignal) {
  const handle=await open(input,'r');const header=Buffer.alloc(4096);try{await handle.read(header,0,header.length,0);}finally{await handle.close();}
  const detected=sniffMedia(header);if(detected.type!==type)throw new Error('Detected media type mismatch');
  if(type==='video'){
    const probe=JSON.parse(await runMediaCommand('ffprobe',['-v','error','-show_streams','-show_format','-of','json',input],signal));
    const video=probe.streams?.find((stream:{codec_type:string})=>stream.codec_type==='video');
    if(!video||!Number.isFinite(Number(probe.format?.duration))||Number(probe.format.duration)<=0)throw new Error('Video has no playable stream');
    const hdr=['smpte2084','arib-std-b67'].includes(video.color_transfer);
    const output=`${directory}/asset.mp4`;await runMediaCommand('ffmpeg',videoArguments(input,output,hdr),signal);
    const thumbnail=`${directory}/thumbnail.jpg`;
    await runMediaCommand('ffmpeg',['-hide_banner','-nostdin','-y','-threads','2','-filter_threads','2','-i',output,'-frames:v','1','-vf','scale=480:480:force_original_aspect_ratio=decrease',thumbnail],signal);
    const result=JSON.parse(await runMediaCommand('ffprobe',['-v','error','-show_streams','-show_format','-of','json',output],signal));const stream=result.streams.find((s:{codec_type:string})=>s.codec_type==='video');
    return {output,thumbnail,extension:'mp4',contentType:'video/mp4',metadata:{width:stream.width,height:stream.height,duration:Number(result.format.duration),codec:'h264',audio:'aac',hdrToSdr:hdr,size:(await stat(output)).size}};
  }
  let decoded=input;
  if(detected.format==='heic'){
    decoded=`${directory}/decoded.png`;
    // libheif handles iPhone HEIC, including 10-bit HEVC, independently of sharp's bundled libvips.
    const heif=await runMediaCommand('heif-info',[input],signal);const dimensions=[...heif.matchAll(/(\d+)x(\d+)/g)];
    if(!dimensions.length||dimensions.some(m=>Number(m[1])*Number(m[2])>40_000_000))throw new Error('HEIC exceeds decoded pixel limit');
    await runMediaCommand('heif-convert',[input,decoded],signal);
  }
  if(detected.format==='svg'){
    const {readFile}=await import('node:fs/promises');const markup=await readFile(input,'utf8');
    if(/(?:<!ENTITY|<!DOCTYPE|(?:href|url)\s*[=(])/i.test(markup))throw new Error('External SVG references are unsupported');
  }
  const image=sharp(decoded,{limitInputPixels:40_000_000,animated:true,failOn:'error'});const info=await image.metadata();
  if(!info.width||!info.height||info.width*info.height>40_000_000)throw new Error('Image exceeds decoded pixel limit');
  const animated=(info.pages||1)>1;const extension=animated?'webp':'png';const output=`${directory}/asset.${extension}`;
  await (animated?image.webp():image.rotate().png()).toFile(output);
  if((await stat(output)).size>IMAGE_LIMIT)throw new Error('Normalized image exceeds 50MiB');
  const thumbnail=`${directory}/thumbnail.webp`;await sharp(output,{limitInputPixels:40_000_000}).rotate().resize(480,480,{fit:'inside',withoutEnlargement:true}).webp().toFile(thumbnail);
  const normalized=await sharp(output).metadata();
  return {output,thumbnail,extension,contentType:`image/${extension}`,metadata:{width:normalized.width,height:normalized.height,pages:info.pages||1,animated,alpha:info.hasAlpha||false,size:(await stat(output)).size}};
}
