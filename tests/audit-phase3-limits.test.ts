import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ buckets: [] as string[] }));
vi.mock('@/lib/request-rate-limit', () => ({ withSourceRateLimit: (bucket: string, handler: any) => async (req: any, ...rest: any[]) => { mocks.buckets.push(bucket); return handler(req, ...rest); } }));
vi.mock('@/lib/prisma', () => ({ prisma: { networkConnection: { findMany: async () => [] }, wifiUser: { upsert: vi.fn() }, log: { create: vi.fn() } } }));
vi.mock('@/lib/redis', () => ({ redis: {}, isVideoWatched: vi.fn(), setVideoWatched: vi.fn() }));
vi.mock('@/lib/attendance/runtime', () => ({ resolvePortalAccess: vi.fn(async () => null), hasPublishedGate: () => false, requiresSignedPortalSession: () => false, parseDevice: () => 'mobile', cleanMac: (mac: string) => mac, readPortalSessionId: () => null, PortalContextError: class extends Error {} }));
vi.mock('@/lib/network/campaign-hotspot', () => ({ isUnifiPortalRequest: () => false, authorizeUnifiPortal: vi.fn(), CampaignHotspotError: class extends Error {} }));
vi.mock('@/lib/network/portal-grant-worker', () => ({ wakePortalGrantWorker: vi.fn() }));
import { GET, POST } from '@/app/api/connect/route';
import { handleVideoAdvertisement } from '@/lib/video-ad-route';
import { timeRange } from '@/lib/monitor/core';
import { NextRequest } from 'next/server';
beforeEach(() => { mocks.buckets.length = 0; });
describe('portal request budgets (audit F-9367d9f741)', () => {
  it('charges state-changing GET /api/connect to portalWrite and status polls to portalRead', async () => {
    await GET(new NextRequest('https://wifi.example/api/connect?mac=aa:bb:cc:dd:ee:ff&campaignId=c'));
    await GET(new NextRequest('https://wifi.example/api/connect?attemptId=x'));
    await POST(new NextRequest('https://wifi.example/api/connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
    expect(mocks.buckets).toEqual(['portalWrite', 'portalRead', 'portalWrite']);
  });
});
describe('video-ad body bounds (audit F-6b06847123)', () => {
  it('refuses oversized and non-JSON bodies before parsing', async () => {
    const big = new NextRequest('https://wifi.example/api/video-start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(20000) }) });
    expect((await handleVideoAdvertisement(big, true)).status).toBe(413);
    const plain = new NextRequest('https://wifi.example/api/video-start', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    expect((await handleVideoAdvertisement(plain, true)).status).toBe(415);
  });
});
describe('monitor time presets (audit F-dea5e6bc61)', () => {
  it('accepts only own preset keys', () => {
    expect(timeRange('7d')).toBe(604800);
    for (const key of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) expect(timeRange(key)).toBe(86400);
  });
});
