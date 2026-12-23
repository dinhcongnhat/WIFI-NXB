import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  identity: vi.fn(),
  tick: vi.fn(),
  resolve: vi.fn(),
  siteRequest: vi.fn(),
  redis: { set: vi.fn(), eval: vi.fn() },
  wlans: vi.fn(),
  devices: vi.fn(),
  adapter: vi.fn(),
  cleanup: vi.fn(),
  db: {
    template: { count: vi.fn() },
    campaign: { count: vi.fn(), findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    wifiUser: { count: vi.fn(), findMany: vi.fn() },
    log: { count: vi.fn(), findMany: vi.fn() },
    attendanceSession: { findMany: vi.fn(), updateMany: vi.fn() },
    monitoringTarget: { findMany: vi.fn() },
    systemSetting: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    operationalLog: { findMany: vi.fn() },
    auditLog: { findMany: vi.fn(), count: vi.fn() },
  },
}));

vi.mock('@/lib/prisma', () => ({ prisma: mocks.db }));
vi.mock('@/lib/redis', () => ({ redis: mocks.redis }));
vi.mock('@/lib/api-access', async (original) => ({
  ...(await original<any>()),
  getIdentity: mocks.identity,
  withPermission: (_level: any, handler: any) => handler,
}));
vi.mock('@/lib/auth', () => ({ authenticateRequest: () => ({ id: 'admin' }) }));
vi.mock('@/lib/network/campaign-hotspot-worker', () => ({ runCampaignHotspotTick: mocks.tick }));
vi.mock('@/lib/network/connections', () => ({ resolveConnection: mocks.resolve }));
vi.mock('@/lib/network/campaign-hotspot', () => ({
  configuredHotspotSites: () => ['default'],
  hotspotClient: () => ({ siteRequest: mocks.devices }),
  hotspotPortalReady: vi.fn(async () => true),
  readHotspotWlans: mocks.wlans,
  controllerRows: (v: any) => v.data,
}));
vi.mock('@/lib/attendance/meeting-wifi-unifi', () => ({ createUnifiMeetingWifiAdapter: mocks.adapter }));
vi.mock('@/lib/attendance/meeting-access-cleanup', () => ({ runMeetingAccessCleanupTick: mocks.cleanup }));
vi.mock('@/lib/attendance/meeting-access-renewal', () => ({
  runMeetingAccessRenewalTick: vi.fn(async () => ({ considered: 0, renewed: 0, failed: 0 })),
}));
vi.mock('@/lib/unifi', () => ({
  UnifiClient: class {
    login = async () => ({});
    siteRequest = mocks.siteRequest;
  },
}));

import { GET as getDashboard } from '@/app/api/dashboard/route';
import { GET as getReports } from '@/app/api/reports/route';
import { POST as createCampaign } from '@/app/api/campaigns/route';
import { GET as getAuditLogs } from '@/app/api/admin/audit/route';
import { logs as getMonitorLogs } from '@/lib/monitor/api';
import { runMeetingWifiTick, MEETING_WIFI_STATUS_KEY } from '@/lib/attendance/meeting-wifi-worker';
import { asciiExportFilename } from '@/lib/attendance/export-filename';

describe('Manual QA 2026-12-11 bugfixes regression suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.identity.mockResolvedValue({ id: 'sa', username: 'admin', role: 'SUPERADMIN', permissions: {} });
  });

  it('BUG-01: Internet Caddyfiles return RFC 8908 non-captive JSON on /api/captive instead of 404', () => {
    for (const rel of ['deploy/Caddyfile.wifi-domain', 'deploy/Caddyfile.wifi-domain.safeline']) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(content).not.toContain('respond /api/captive 404');
      expect(content).toContain('handle /api/captive');
      expect(content).toContain('application/captive+json');
      expect(content).toContain('"captive":false');
    }
  });

  it('BUG-02: monitor logs (source=application) merge AuditLog entries and /api/admin/audit paginates audit rows', async () => {
    const now = new Date();
    mocks.db.operationalLog.findMany.mockResolvedValue([]);
    mocks.db.auditLog.findMany.mockResolvedValue([
      {
        id: 'aud-1',
        actorId: 'sa',
        actorName: 'admin',
        action: 'POST /api/users',
        status: 'ok',
        connectionId: null,
        deviceId: null,
        before: null,
        after: { created: 'test_manual' },
        error: null,
        createdAt: now,
      },
    ]);
    mocks.db.auditLog.count.mockResolvedValue(1);

    const monRes = await getMonitorLogs(new NextRequest('https://wifi.nxbctqg.net/api/monitor/logs?source=application&range=24h'));
    expect(monRes.status).toBe(200);
    const monBody = await monRes.json();
    expect(monBody.data).toHaveLength(1);
    expect(monBody.data[0]).toMatchObject({
      id: 'audit:aud-1',
      source: 'application',
      message: expect.stringContaining('POST /api/users'),
    });

    const auditRes = await getAuditLogs(new NextRequest('https://wifi.nxbctqg.net/api/admin/audit?page=1&pageSize=20'));
    expect(auditRes.status).toBe(200);
    const body = await auditRes.json();
    expect(body.success).toBe(true);
    expect(body.meta.total).toBe(1);
    expect(body.data[0].action).toBe('POST /api/users');
  });

  it('BUG-04: creating a paused manual-SSID draft campaign succeeds without UniFi controller writes', async () => {
    process.env.CAMPAIGN_HOTSPOT_ENABLED = 'true';
    mocks.db.campaign.create.mockImplementation(async ({ data }: any) => ({ id: 'draft-1', ...data }));

    const req = new NextRequest('https://wifi.nxbctqg.net/api/campaigns', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: '[TEST-MANUAL] Draft Campaign',
        ssid: 'TEST-MANUAL-SSID',
        templateId: 'tpl-1',
        startTime: '2030-01-01T08:00:00Z',
        endTime: '2030-01-02T08:00:00Z',
        active: false,
      }),
    });

    const res = await createCampaign(req);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.active).toBe(false);
    expect(json.data.ssid).toBe('TEST-MANUAL-SSID');
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(mocks.tick).not.toHaveBeenCalled();
  });

  it('BUG-05: future READY meeting session (e.g. year 2030) does NOT touch live Floor 11 APs', async () => {
    process.env.APP_SERVER_MODE = 'backend';
    process.env.CAMPAIGN_HOTSPOT_ENABLED = 'true';
    mocks.redis.set.mockResolvedValue('OK');
    mocks.redis.eval.mockResolvedValue(1);
    mocks.cleanup.mockResolvedValue({ pending: 0, revoked: 0, failed: 0 });
    mocks.db.systemSetting.findMany.mockResolvedValue([]);
    mocks.db.systemSetting.findUnique.mockResolvedValue({
      value: { version: 1, attendanceEnabled: true, manageRoomWifi: true },
    });
    // Meeting scheduled far in the future (2030) — should not be returned by time-bounded query
    mocks.db.attendanceSession.findMany.mockImplementation(async (args: any) => {
      const futureSession = {
        id: 'future-2030',
        status: 'READY',
        ssid: 'WIFI PHÒNG HỌP',
        unifiSite: 'default',
        startTime: new Date('2030-06-01T09:00:00Z'),
        endTime: new Date('2030-06-01T11:00:00Z'),
      };
      const orClauses = args?.where?.OR || [];
      const matches = orClauses.some((clause: any) => {
        if (clause.status === 'ACTIVE') return futureSession.status === 'ACTIVE';
        if (clause.status === 'READY' && clause.startTime?.lte) {
          return futureSession.startTime <= clause.startTime.lte;
        }
        return false;
      });
      return matches ? [futureSession] : [];
    });

    await runMeetingWifiTick();
    expect(mocks.adapter).not.toHaveBeenCalled();
    expect(mocks.wlans).not.toHaveBeenCalled();
    const statusCall = mocks.redis.set.mock.calls.filter((c) => c[0] === MEETING_WIFI_STATUS_KEY).at(-1);
    expect(JSON.parse(statusCall?.[1] || '{}').status).toBe('idle');
  });

  it('BUG-06 & BUG-07: reports keep unfiltered allCampaigns when filtered and paginate logs', async () => {
    const allCamps = [
      { id: 'c1', name: 'Campaign 1', ssid: 'SSID-1', active: true },
      { id: 'c2', name: 'Campaign 2', ssid: 'SSID-2', active: true },
    ];
    const now = new Date();
    const fakeLogs = Array.from({ length: 65 }, (_, i) => ({
      id: `log-${i}`,
      mac: `aa:bb:cc:dd:ee:${String(i).padStart(2, '0')}`,
      ip: `10.0.0.${i + 1}`,
      phone: null,
      campaignId: 'c1',
      loginTime: new Date(now.getTime() - i * 60000),
      campaign: { name: 'Campaign 1', ssid: 'SSID-1' },
    }));

    mocks.db.campaign.findMany
      .mockResolvedValueOnce(allCamps) // unfiltered allCampaigns
      .mockResolvedValueOnce([{ ...allCamps[0], template: null, _count: { logs: 65, attendanceSessions: 0 } }]);
    mocks.db.attendanceSession.findMany.mockResolvedValue([]);
    mocks.db.log.findMany.mockResolvedValue(fakeLogs);
    mocks.db.log.count.mockResolvedValue(65);
    mocks.db.wifiUser.count.mockResolvedValue(65);
    mocks.db.monitoringTarget.findMany.mockResolvedValue([]);

    const req = new NextRequest('https://wifi.nxbctqg.net/api/reports?days=30&campaignId=c1&logsPage=2&logsPageSize=20');
    const res = await getReports(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.allCampaigns).toHaveLength(2);
    expect(body.data.recentLogs).toHaveLength(20);
    expect(body.data.logsPagination).toEqual({ page: 2, pageSize: 20, total: 65, totalPages: 4 });
  });

  it('BUG-10: dashboard ?days=7 returns exactly 7 daily bars (never 8)', async () => {
    mocks.db.template.count.mockResolvedValue(2);
    mocks.db.campaign.count.mockResolvedValue(2);
    mocks.db.wifiUser.count.mockResolvedValue(100);
    mocks.db.log.findMany.mockResolvedValue([]);
    mocks.db.log.count.mockResolvedValue(5);
    mocks.db.campaign.findMany.mockResolvedValue([]);
    mocks.db.wifiUser.findMany.mockResolvedValue([]);

    const res = await getDashboard(new NextRequest('https://wifi.nxbctqg.net/api/dashboard?days=7'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.charts.dailyGrowth).toHaveLength(7);
  });

  it('BUG-13: asciiExportFilename preserves Vietnamese letters cleanly without dropping Đ or ể', () => {
    const out = asciiExportFilename('Điểm danh - [TEST-MANUAL] Họp thử nghiệm - 2030-06-01.xlsx');
    expect(out.startsWith('Diem_danh_')).toBe(true);
    expect(out).not.toContain('i_m_danh');
    expect(out.endsWith('.xlsx')).toBe(true);
  });
});
