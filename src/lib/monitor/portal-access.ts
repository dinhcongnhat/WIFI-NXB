import { open, stat } from 'node:fs/promises';
import { prisma } from '@/lib/prisma';

/**
 * Portal API service levels measured from real guest traffic in the Caddy access log.
 * Caddy already strips query strings and headers (deploy/Caddyfile.wifi-domain), so only
 * path, status and duration are read. Portal code is not touched or wrapped.
 */
export const PORTAL_API_GROUPS = [
  { key: 'api.captive', name: 'API /api/captive', label: 'Kiểm tra cổng (CAPPORT)', match: (p: string) => p === '/api/captive' },
  { key: 'api.portal', name: 'API /api/portal', label: 'Tải cấu hình portal', match: (p: string) => p === '/api/portal' || p.startsWith('/api/portal/') },
  { key: 'api.connect-status', name: 'API /api/connect/status', label: 'Theo dõi cấp quyền', match: (p: string) => p.startsWith('/api/connect/status') },
  { key: 'api.connect', name: 'API /api/connect', label: 'Bấm Kết nối', match: (p: string) => p === '/api/connect' || (p.startsWith('/api/connect/') && !p.startsWith('/api/connect/status')) },
  { key: 'api.attendance-portal', name: 'API /api/attendance/portal', label: 'Gửi điểm danh', match: (p: string) => p.startsWith('/api/attendance/portal') },
  { key: 'web.portal', name: 'Trang /portal', label: 'Trang portal (HTML)', match: (p: string) => p === '/portal' || p.startsWith('/portal/') || p === '/wifi' || p.startsWith('/wifi/') },
] as const;

export interface AccessEntry { path: string; status: number; durationMs: number }

export function parseAccessLine(line: string): AccessEntry | null {
  try {
    const row = JSON.parse(line);
    const path = String(row.portal_path ?? row.request?.uri ?? '').split('?')[0];
    const status = Number(row.status);
    const duration = Number(row.duration);
    if (!path || !Number.isFinite(status) || !Number.isFinite(duration)) return null;
    return { path, status, durationMs: duration * 1000 };
  } catch {
    return null;
  }
}

export function percentile(sorted: number[], p: number): number | undefined {
  if (!sorted.length) return undefined;
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[rank];
}

/** Window metrics per endpoint group. Latency is omitted (missing, not zero) without traffic. */
export function aggregateAccess(entries: AccessEntry[], windowSeconds: number) {
  const minutes = Math.max(windowSeconds, 1) / 60;
  return PORTAL_API_GROUPS.map(group => {
    const rows = entries.filter(e => group.match(e.path));
    const durations = rows.map(r => r.durationMs).sort((a, b) => a - b);
    const errors = rows.filter(r => r.status >= 500).length;
    // 499 = client gave up (Caddy logs it when the phone closes the request).
    const abandoned = rows.filter(r => r.status === 499).length;
    const metrics: Record<string, number | undefined> = {
      'http.rpm': Math.round((rows.length / minutes) * 100) / 100,
      'http.5xx.percent': rows.length ? Math.round((errors / rows.length) * 10000) / 100 : 0,
      'http.abandoned.count': abandoned,
      'http.latency.p50.ms': percentile(durations, 50),
      'http.latency.p95.ms': percentile(durations, 95),
    };
    return { group, count: rows.length, metrics };
  });
}

interface Checkpoint { inode: string; offset: number; readAt: number }
const MAX_READ = 8 * 1024 * 1024;

/**
 * Reads lines appended since the last cycle. The first run starts at end-of-file so history is not
 * replayed as one burst. A rotated file (new inode) restarts from its beginning.
 */
export async function readNewAccessLines(path: string, now = Date.now()) {
  let info;
  try { info = await stat(path); } catch (error: any) {
    if (error?.code === 'ENOENT' || error?.code === 'EACCES') return { available: false as const };
    throw error;
  }
  const key = 'portal-access';
  const inode = `${info.dev}:${info.ino}`;
  const saved = (await prisma.monitoringCheckpoint.findUnique({ where: { key } }))?.value as unknown as Checkpoint | undefined;
  let start: number;
  if (!saved) start = info.size;
  else if (saved.inode !== inode || saved.offset > info.size) start = 0;
  else start = saved.offset;
  const windowSeconds = saved ? Math.min(300, Math.max(1, (now - saved.readAt) / 1000)) : 0;
  const length = Math.min(info.size - start, MAX_READ);
  const lines: string[] = [];
  let consumed = 0;
  if (length > 0 && saved) {
    const handle = await open(path, 'r');
    try {
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, start);
      const end = buffer.lastIndexOf(10);
      if (end >= 0) {
        consumed = end + 1;
        lines.push(...buffer.subarray(0, end).toString('utf8').split('\n').filter(Boolean));
      }
    } finally { await handle.close(); }
  }
  const value: Checkpoint = { inode, offset: saved ? start + consumed : info.size, readAt: now };
  await prisma.monitoringCheckpoint.upsert({ where: { key }, create: { key, value: { ...value } }, update: { value: { ...value } } });
  return { available: true as const, primed: !!saved, windowSeconds, lines };
}

export async function collectPortalAccess(
  save: (observation: { key: string; name: string; kind: string; metrics: Record<string, number | undefined>; metadata?: Record<string, unknown> }) => Promise<unknown>,
  path = process.env.MONITOR_PORTAL_ACCESS_LOG || '/caddy-data/portal-access.json',
) {
  const read = await readNewAccessLines(path);
  if (!read.available || !read.primed || read.windowSeconds < 5) return { available: read.available, groups: 0 };
  const entries = read.lines.map(parseAccessLine).filter((e): e is AccessEntry => e !== null);
  const groups = aggregateAccess(entries, read.windowSeconds);
  for (const { group, count, metrics } of groups) {
    await save({
      key: group.key,
      name: group.name,
      kind: 'api',
      metrics,
      metadata: { label: group.label, source: 'caddy-access-log', windowSeconds: Math.round(read.windowSeconds), requests: count },
    });
  }
  return { available: true, groups: groups.length };
}
