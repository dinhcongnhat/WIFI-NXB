import { beforeEach, describe, expect, it, vi } from 'vitest';
const send = vi.hoisted(() => vi.fn());
const mocks = vi.hoisted(() => ({
  identity: vi.fn(),
  templates: vi.fn(),
  campaigns: vi.fn(),
}));
vi.mock('../src/lib/minio', async () => { const media = await import('../src/lib/media'); return { ...media, BUCKET:'test',s3Client:{send}, HeadObjectCommand: class { constructor(public input: unknown) {} }, GetObjectCommand: class { constructor(public input: unknown) {} } }; });
vi.mock('@/lib/api-access', () => ({ getIdentity: mocks.identity }));
vi.mock('@/lib/prisma', () => ({ prisma: { template: { findMany: mocks.templates }, campaign: { findMany: mocks.campaigns } } }));
import { GET, HEAD } from '../src/app/api/media/[...key]/route';
import { NextRequest } from 'next/server';
const context = { params:Promise.resolve({key:['videos','sample.mp4']}) };
const metadata = { ContentType:'video/mp4', ContentLength:100, ETag:'"version"' };
beforeEach(()=>{
  send.mockReset();
  mocks.identity.mockRejectedValue(new Error('unauth'));
  mocks.templates.mockResolvedValue([{ layoutJson: { src: '/api/media/videos/sample.mp4', svg: '/api/media/images/a.svg' }, thumbnail: null, publishedRevision: null }]);
  mocks.campaigns.mockResolvedValue([]);
});
describe('same-origin streaming',()=>{
 it('streams a byte range with 206 and metadata for published portal media',async()=>{ send.mockResolvedValueOnce(metadata).mockResolvedValueOnce({ContentLength:10,ContentRange:'bytes 0-9/100',Body:{transformToWebStream:()=>new ReadableStream({ start(controller){controller.enqueue(new Uint8Array(10));controller.close();} })}}); const response = await GET(new NextRequest('http://localhost/api/media/videos/sample.mp4',{headers:{range:'bytes=0-9'}}),context); expect(response.status).toBe(206);expect(response.headers.get('content-range')).toBe('bytes 0-9/100');expect((await response.arrayBuffer()).byteLength).toBe(10); });
 it('returns HEAD metadata without getting a body',async()=>{send.mockResolvedValueOnce(metadata);const response=await HEAD(new NextRequest('http://localhost/api/media/videos/sample.mp4'),context);expect(response.headers.get('content-length')).toBe('100');expect(send).toHaveBeenCalledTimes(1);});
 it('uses ETag cache validators',async()=>{send.mockResolvedValueOnce(metadata);const response=await GET(new NextRequest('http://localhost/api/media/videos/sample.mp4',{headers:{'if-none-match':'"version"'}}),context);expect(response.status).toBe(304);expect(send).toHaveBeenCalledTimes(1);});
 it('refuses invalid paths and active legacy SVG',async()=>{const bad=await GET(new NextRequest('http://localhost/api/media/secret/a'),{params:Promise.resolve({key:['secret','a']})});expect(bad.status).toBe(400);expect(send).not.toHaveBeenCalled();send.mockResolvedValueOnce({ContentType:'image/svg+xml'});expect((await GET(new NextRequest('http://localhost/api/media/images/a.svg'),{params:Promise.resolve({key:['images','a.svg']})})).status).toBe(415);});
 it('blocks anonymous access to unreferenced draft uploads while allowing authenticated admins (F-14)',async()=>{
  const anon=await GET(new NextRequest('http://localhost/api/media/images/2026-12-11/draft-only.png'),{params:Promise.resolve({key:['images','2026-12-11','draft-only.png']})});
  expect(anon.status).toBe(404);
  expect(send).not.toHaveBeenCalled();
  mocks.identity.mockResolvedValueOnce({id:'a1',username:'editor',role:'EDITOR',permissions:{media:'edit'}});
  send.mockResolvedValueOnce({ContentType:'image/png',ContentLength:4}).mockResolvedValueOnce({ContentLength:4,Body:{transformToWebStream:()=>new ReadableStream({start(c){c.enqueue(new Uint8Array(4));c.close();}})}});
  const authed=await GET(new NextRequest('http://localhost/api/media/images/2026-12-11/draft-only.png'),{params:Promise.resolve({key:['images','2026-12-11','draft-only.png']})});
  expect(authed.status).toBe(200);
 });
});

it('closes the S3 source when the browser abandons playback during a pending read', async () => {
  const { PassThrough } = await import('node:stream');
  const source = new PassThrough();
  send.mockResolvedValueOnce(metadata).mockResolvedValueOnce({ContentLength:100,Body:source});
  const response = await GET(new NextRequest('http://localhost/api/media/videos/sample.mp4'),context);
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  source.write(Buffer.from([1,2]));
  expect((await reader.read()).value).toEqual(Buffer.from([1,2]));
  const pending = reader.read();
  await reader.cancel();
  expect((await pending).done).toBe(true);
  expect(source.destroyed).toBe(true);
});
