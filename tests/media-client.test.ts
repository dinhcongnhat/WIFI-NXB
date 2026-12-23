import { it, expect, vi, afterEach } from 'vitest';
import { uploadMedia, retryMediaRequest } from '../src/lib/media-upload-client';
afterEach(()=>vi.unstubAllGlobals());
it('makes at most four attempts including three retries and stops on permanent rejection',async()=>{
 let calls=0;const value=await retryMediaRequest(async()=>{if(++calls<4)throw new TypeError('offline');return 7;},undefined,async()=>{});
 expect(value).toBe(7);expect(calls).toBe(4);
 calls=0;await expect(retryMediaRequest(async()=>{calls++;throw Object.assign(new Error('forbidden'),{status:403});},undefined,async()=>{})).rejects.toThrow('forbidden');expect(calls).toBe(1);
});
it('uploads with bounded concurrency and commits only a ready output',async()=>{
 let active=0,peak=0;const parts:number[]=[];let polls=0;
 const transport=vi.fn(async(url:string,init?:RequestInit)=>{
  if(url==='/api/media/uploads')return Response.json({id:'test',status:'uploading',partSize:8_388_608,parts:[]});
  if(url.includes('/parts/')){active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,3));active--;parts.push(Number(url.split('/').pop()));return Response.json({success:true});}
  if(init?.method==='POST')return Response.json({id:'test',status:'queued'});
  polls++;return Response.json(polls===1?{id:'test',status:'processing'}:{id:'test',status:'ready',data:{url:'/api/media/images/ready.png',key:'images/ready.png',type:'image'}});
 });
 const data=await uploadMedia(new File([new Uint8Array(16_777_219)],'sample.png',{type:'image/png'}),{transport:transport as typeof fetch,wait:async()=>{}});
 expect(peak).toBe(2);expect(parts.sort()).toEqual([1,2,3]);expect(polls).toBe(2);expect(data.url).toBe('/api/media/images/ready.png');
});
it('aborted uploads cannot deliver an existing ready output',async()=>{
 const controller=new AbortController();controller.abort();
 await expect(uploadMedia(new File(['a'],'a.png',{type:'image/png'}),{signal:controller.signal,transport:vi.fn() as never})).rejects.toThrow();
});

it('keeps the HTTP status for an empty gateway rejection and never retries it', async () => {
  const transport = vi.fn(async () => new Response(null, {status: 413}));
  await expect(uploadMedia(new File(['a'], 'a.mp4'), { transport, wait: async () => {} }))
    .rejects.toMatchObject({status: 413, message: expect.stringContaining('413')});
  expect(transport).toHaveBeenCalledTimes(1);
});

it('reports acknowledged parts and cleans up the session after cancellation', async () => {
  const controller = new AbortController();
  const progress: number[] = [];
  const transport = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/media/uploads') return Response.json({ id:'clip', partSize:4, parts:[] });
    if (init?.method === 'DELETE') return Response.json({success:true});
    if (init?.method === 'POST') return Response.json({status:'failed'});
    return Response.json({success:true});
  });
  const options = {transport: transport as typeof fetch, signal:controller.signal,
    onProgress: (percent:number) => { progress.push(percent); controller.abort(); }};
  await expect(uploadMedia(new File(['abcdefghijk'], 'clip.mp4'), options)).rejects.toThrow();
  expect(progress[0]).toBeGreaterThan(0);
  expect(transport).toHaveBeenCalledWith('/api/media/uploads/clip',expect.objectContaining({method:'DELETE'}));
});
