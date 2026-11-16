import { createHash, timingSafeEqual } from 'node:crypto';
export const PART_SIZE = 8 * 1024 * 1024;
export const IMAGE_LIMIT = 50 * 1024 * 1024;
export const VIDEO_LIMIT = 1024 * 1024 * 1024;
export const UPLOAD_TTL = 24 * 60 * 60 * 1000;
export function validateUploadInput(input: {name?: unknown; size?: unknown; type?: unknown; folderId?: unknown}) {
  const name=typeof input.name==='string' ? input.name.trim().slice(0,255) : '';
  const mime=typeof input.type==='string' ? input.type : '';
  const type = mime.startsWith('video/') || /\.(mov|mp4|m4v|webm|ogv|ogg|mkv|avi)$/i.test(name) ? 'video' as const : 'image' as const;
  const size=Number(input.size);
  if(!name || !Number.isSafeInteger(size) || size<1 || size>(type==='video'?VIDEO_LIMIT:IMAGE_LIMIT)) throw new Error('Ảnh tối đa 50MiB; video tối đa 1GiB.');
  const folderId=typeof input.folderId==='string' && /^[a-zA-Z0-9_-]{1,100}$/.test(input.folderId) && !['all','uncategorized'].includes(input.folderId) ? input.folderId : null;
  return {name,size,type,mime,folderId};
}
export function expectedPartSize(size:number, part:number) {
  if(!Number.isInteger(part)||part<1||part>Math.ceil(size/PART_SIZE))throw new Error('Invalid part number');
  return Math.min(PART_SIZE,size-(part-1)*PART_SIZE);
}
export function sniffMedia(bytes:Buffer):{type:'image'|'video';format:string} {
  const text=bytes.subarray(0,4096).toString('utf8');
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {type:'image',format:'png'};
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return {type:'image',format:'jpeg'};
  if(/^GIF8[79]a/.test(text))return {type:'image',format:'gif'};
  if(text.startsWith('RIFF')&&text.slice(8,12)==='WEBP')return {type:'image',format:'webp'};
  if(bytes.subarray(4,8).toString()==='ftyp'){
    const brands=bytes.subarray(8,64).toString();
    if(/heic|heix|hevc|hevx|mif1|msf1/.test(brands))return {type:'image',format:'heic'};
    if(/avif|avis/.test(brands))return {type:'image',format:'avif'};
    if(/qt  /.test(brands))return {type:'video',format:'mov'};
    if(/isom|iso[2-9]|mp4[12]|avc1|M4V |dash/.test(brands))return {type:'video',format:'mp4'};
  }
  if(bytes.subarray(0,4).equals(Buffer.from([26,69,223,163])))return {type:'video',format:'webm'};
  if(text.startsWith('OggS'))return {type:'video',format:'ogg'};
  if(text.startsWith('RIFF')&&text.slice(8,12)==='AVI ')return {type:'video',format:'avi'};
  // SVG is decoded in the isolated worker and never published as active markup.
  if(/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text)&&!/(?:<!ENTITY|<!DOCTYPE|(?:href|url)\s*[=(])/i.test(text))return {type:'image',format:'svg'};
  throw new Error('Unsupported media content');
}
export function verifyChecksum(bytes:Buffer, checksum:string) {
  if(!/^[a-f0-9]{64}$/i.test(checksum))return false;
  return timingSafeEqual(createHash('sha256').update(bytes).digest(),Buffer.from(checksum,'hex'));
}
export async function readBoundedBody(body:ReadableStream<Uint8Array>|null,limit:number) {
  if(!body)throw new Error('Missing body');
  const reader=body.getReader();const chunks:Buffer[]=[];let total=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw new Error('Part exceeds byte limit');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
  if(total!==limit)throw new Error('Part byte length mismatch');
  return Buffer.concat(chunks,total);
}
