import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ access: vi.fn(), upsert: vi.fn(), log: vi.fn(), routers: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { networkConnection: { findMany: mocks.routers }, wifiUser: { upsert: mocks.upsert }, log: { create: mocks.log } } }));
vi.mock('@/lib/redis', () => ({ redis: {}, isVideoWatched: vi.fn() }));
vi.mock('@/lib/attendance/runtime', () => ({ resolvePortalAccess: mocks.access, hasPublishedGate: () => false, requiresSignedPortalSession: () => false, parseDevice: () => 'mobile', cleanMac: (mac: string) => mac, readPortalSessionId: () => null, PortalContextError: class extends Error {} }));
vi.mock('@/lib/network/campaign-hotspot', () => ({ isUnifiPortalRequest: () => false, authorizeUnifiPortal: vi.fn(), CampaignHotspotError: class extends Error {} }));
vi.mock('@/lib/network/portal-grant-worker', () => ({ wakePortalGrantWorker: vi.fn() }));
import { GET, POST } from '@/app/api/connect/route';
import { POST as login } from '@/app/api/login/route';
const campaignDestination = 'https://campaign.example/thanks';
const base = { ssid: 'Office', mac: 'aa:bb:cc:dd:ee:ff' };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.routers.mockResolvedValue([]);
  vi.stubEnv('MIKROTIK_HOST', '192.168.1.1');
  vi.stubEnv('MIKROTIK_IP', '');
  vi.stubEnv('HOTSPOT_DNS_NAME', 'hotspot.example');
  vi.stubEnv('MIKROTIK_HOTSPOT_DNS_NAME', '');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://portal.example');
  mocks.access.mockResolvedValue({ effectiveTemplateId: 'template', layout: {}, campaign: { id: 'campaign', redirectUrl: campaignDestination } });
});
afterEach(() => vi.unstubAllEnvs());
const attacks = ['https://attacker.example/phish', '//attacker.example/phish', 'http://attacker@192.168.1.1/login', 'http://192.168.1.1:6666/login', 'http://10.99.0.1/login', 'http://localhost/login'];
describe('legacy public connect destinations', () => {
  it.each(attacks)('ignores caller redirectUrl %s in GET and form POST', async redirectUrl => {
    const params = new URLSearchParams({ ...base, redirectUrl, trial: 'http://192.168.1.1/login' });
    const get = await GET(new NextRequest(`http://localhost/api/connect?${params}`));
    const post = await POST(new NextRequest('http://localhost/api/connect', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: params.toString() }));
    for (const response of [get, post]) {
      expect(response.status).toBe(302);
      const target = new URL(response.headers.get('location')!);
      expect(target.origin).toBe('http://192.168.1.1');
      expect(target.searchParams.get('dst')).toBe(campaignDestination);
      expect(target.searchParams.get('username')).toBe(`T-${base.mac.toUpperCase()}`);
    }
  });
  it.each(attacks)('never redirects to an untrusted login candidate %s', async trial => {
    const response = await GET(new NextRequest(`http://localhost/api/connect?${new URLSearchParams({ ...base, trial })}`));
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(campaignDestination);
    const loginResponse = await login(new NextRequest('http://localhost/api/login', { method: 'POST', body: JSON.stringify({ ...base, trial }) }));
    expect(loginResponse.status).toBe(400);
  });
  it('uses a saved default router without legacy environment variables and never its API port', async () => {
    vi.stubEnv('MIKROTIK_HOST', '');
    vi.stubEnv('HOTSPOT_DNS_NAME', '');
    mocks.routers.mockResolvedValue([{ baseUrl: 'https://192.168.10.1:8728' }]);
    for (const [trial, expected] of [['http://192.168.10.1/login', 'http://192.168.10.1'], ['https://192.168.10.1/login', 'https://192.168.10.1'], ['http://192.168.10.1:8728/login', null]] as const) {
      const response = await login(new NextRequest('http://localhost/api/login', { method: 'POST', body: JSON.stringify({ ...base, trial }) }));
      expect(response.status).toBe(expected ? 200 : 400);
      if (expected) expect(new URL((await response.json()).data.redirect).origin).toBe(expected);
    }
    mocks.routers.mockResolvedValue([{ baseUrl: 'https://192.168.10.1' }, { baseUrl: 'https://192.168.10.2' }]);
    const ambiguous = await login(new NextRequest('http://localhost/api/login', { method: 'POST', body: JSON.stringify({ ...base, trial: 'http://192.168.10.1/login' }) }));
    expect(ambiguous.status).toBe(400);
  });
  it('uses only the trusted campaign destination in JSON login', async () => {
    const response = await login(new NextRequest('http://localhost/api/login', { method: 'POST', body: JSON.stringify({ ...base, trial: 'http://hotspot.example/login', redirectUrl: 'https://attacker.example' }) }));
    expect(response.status).toBe(200);
    const target = new URL((await response.json()).data.redirect);
    expect(target.origin).toBe('http://hotspot.example');
    expect(target.searchParams.get('dst')).toBe(campaignDestination);
  });
});
describe('F-5f8f6bc864 unsigned legacy writes', () => {
  it('never writes WifiUser or campaign Log rows for an unsigned legacy request', async () => {
    const body = { ...base, phone: '0900000000', trial: 'http://192.168.1.1/login' };
    expect((await login(new NextRequest('http://localhost/api/login', { method: 'POST', body: JSON.stringify(body) }))).status).toBe(200);
    expect((await GET(new NextRequest(`http://localhost/api/connect?${new URLSearchParams(body)}`))).status).toBe(302);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it('rejects a body-named device from a MikroTik gateway network at /api/login', async () => {
    vi.stubEnv('HOTSPOT_GATEWAY_NETWORKS', '192.168.16.0/21=hs-guest=NXBST-2026');
    const token = 'p'.repeat(40);
    vi.stubEnv('CAPPORT_PROXY_TOKEN', token);
    const { CAPPORT_ORIGIN } = await import('@/lib/network/capport-identity');
    const req = new NextRequest('http://localhost/api/login', { method: 'POST', body: JSON.stringify({ ...base, trial: 'http://192.168.1.1/login' }), headers: { 'x-portal-proxy-token': token, 'x-portal-proto': 'https', 'x-portal-authority': new URL(CAPPORT_ORIGIN).host, 'x-portal-client-ip': '192.168.16.20' } });
    expect((await login(req)).status).toBe(403);
    expect(mocks.access).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
