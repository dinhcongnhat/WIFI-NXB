import { Readable } from 'node:stream';
import { NextRequest } from 'next/server';
import { BUCKET, s3Client, GetObjectCommand, HeadObjectCommand, isSafeMediaKey } from '@/lib/minio';
import { withSourceRateLimit } from '@/lib/request-rate-limit';
import { getIdentity } from '@/lib/api-access';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PUBLISHED_CACHE_MS = 15_000;
let publishedCache: { keys: Set<string>; expiresAt: number } | null = null;

function collectKeys(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 40 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    const normalized = value.startsWith('/api/media/') ? value.slice(11).split('?')[0] : value;
    try {
      const decoded = normalized.split('/').map(decodeURIComponent).join('/');
      if (isSafeMediaKey(decoded)) out.add(decoded);
    } catch {
      if (isSafeMediaKey(normalized)) out.add(normalized);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) collectKeys(entry, out, depth + 1);
  }
}

async function publishedMediaKeys(forceRefresh = false): Promise<Set<string>> {
  const now = Date.now();
  if (!forceRefresh && publishedCache && publishedCache.expiresAt > now) return publishedCache.keys;
  const keys = new Set<string>();
  const [templates, campaigns, sessions] = await Promise.all([
    prisma.template.findMany({
      where: { status: 'published' },
      select: { layoutJson: true, thumbnail: true, publishedRevision: { select: { layoutJson: true } } },
    }),
    prisma.campaign.findMany({
      where: { active: true },
      select: { template: { select: { layoutJson: true, thumbnail: true, publishedRevision: { select: { layoutJson: true } } } } },
    }),
    prisma.attendanceSession?.findMany
      ? prisma.attendanceSession.findMany({
          where: { templateId: { not: null }, status: { in: ['active', 'ACTIVE', 'scheduled', 'SCHEDULED'] } },
          select: { template: { select: { layoutJson: true, thumbnail: true, publishedRevision: { select: { layoutJson: true } } } } },
        })
      : Promise.resolve([]),
  ]);
  for (const t of templates) {
    collectKeys(t.layoutJson, keys);
    collectKeys(t.thumbnail, keys);
    collectKeys(t.publishedRevision?.layoutJson, keys);
  }
  for (const c of campaigns) {
    if (!c.template) continue;
    collectKeys(c.template.layoutJson, keys);
    collectKeys(c.template.thumbnail, keys);
    collectKeys(c.template.publishedRevision?.layoutJson, keys);
  }
  for (const s of sessions) {
    if (!s.template) continue;
    collectKeys(s.template.layoutJson, keys);
    collectKeys(s.template.thumbnail, keys);
    collectKeys(s.template.publishedRevision?.layoutJson, keys);
  }
  publishedCache = { keys, expiresAt: now + PUBLISHED_CACHE_MS };
  return keys;
}

/**
 * Prevents anonymous access to unreferenced / draft uploads (F-14):
 * - Authenticated admins may read any valid media key (CMS builder, library).
 * - Anonymous portal guests may only read keys referenced by a published template or active campaign.
 */
async function canServeMedia(req: NextRequest, key: string): Promise<boolean> {
  try {
    await getIdentity(req);
    return true;
  } catch {}
  try {
    const keys = await publishedMediaKeys(false);
    if (keys.has(key)) return true;
    const fresh = await publishedMediaKeys(true);
    return fresh.has(key);
  } catch {
    return false;
  }
}

// Node's flowing-mode Web adapter can enqueue a late S3 checksum chunk after
// cancellation. Pull one chunk at a time and stop the socket on video seeks.
function playbackStream(source: Readable) {
  const chunks = source[Symbol.asyncIterator]();
  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = await chunks.next();
        if (cancelled) return;
        if (result.done) controller.close();
        else controller.enqueue(result.value);
      } catch (error) {
        if (!cancelled) controller.error(error);
      }
    },
    cancel() {
      cancelled = true;
      source.destroy();
    },
  });
}

async function serve(req: NextRequest, context: { params: Promise<{ key: string[] }> }, head: boolean) {
  const key = (await context.params).key.join('/');
  if (!isSafeMediaKey(key)) return new Response(null, { status: 400 });
  if (!await canServeMedia(req, key)) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const range = req.headers.get('range');
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return new Response(null, { status: 416 });
  try {
    const metadata = await s3Client.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    // Never serve active SVG/HTML from the application's origin, including old uploads.
    const type = metadata.ContentType || '';
    if (!/^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm|ogg))$/.test(type)) return new Response(null, { status: 415 });
    const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'private, max-age=300', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' });
    if (metadata.ETag) headers.set('ETag', metadata.ETag);
    if (metadata.LastModified) headers.set('Last-Modified', metadata.LastModified.toUTCString());
    if (req.headers.get('if-none-match')?.split(',').map(s => s.trim()).some(tag => tag === '*' || tag === metadata.ETag)) return new Response(null, { status: 304, headers });
    if (head) { headers.set('Content-Length', String(metadata.ContentLength || 0)); return new Response(null, { headers }); }
    const ifRange = req.headers.get('if-range');
    const result = await s3Client.send(new GetObjectCommand({ Bucket: BUCKET, Key: key, Range: range && (!ifRange || ifRange === metadata.ETag || ifRange === metadata.LastModified?.toUTCString()) ? range : undefined }));
    headers.set('Content-Length', String(result.ContentLength || 0));
    if (result.ContentRange) headers.set('Content-Range', result.ContentRange);
    if (!result.Body) return new Response(null, { status: 502 });
    const body = result.Body instanceof Readable ? playbackStream(result.Body) : result.Body.transformToWebStream();
    return new Response(body, { status: result.ContentRange ? 206 : 200, headers });
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    return new Response(null, { status: status === 404 ? 404 : status === 416 ? 416 : 502 });
  }
}
// Public only for published portal assets; unreferenced uploads require admin authentication (F-14).
export const GET = withSourceRateLimit('media', (req: NextRequest, context: { params: Promise<{ key: string[] }> }) => serve(req, context, false));
export const HEAD = withSourceRateLimit('media', (req: NextRequest, context: { params: Promise<{ key: string[] }> }) => serve(req, context, true));
