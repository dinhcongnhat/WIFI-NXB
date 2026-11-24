import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_FORM_FIELDS } from '../../src/lib/attendance/constants';

// Bảng điều hành acceptance: every admin screen fits phone/tablet/desktop in light and dark,
// without horizontal page scroll and without text below the 12px floor.
const now = Date.now();
const meeting = {
  id: 'live', name: 'Hội nghị giao ban quý IV', status: 'ACTIVE', location: 'Phòng họp tầng 11',
  startTime: new Date(now - 85 * 60_000).toISOString(), endTime: new Date(now + 125 * 60_000).toISOString(),
  createdAt: new Date(now - 86_400_000).toISOString(), updatedAt: new Date(now).toISOString(), endedAt: null,
  templateId: 'template', templateName: 'Mẫu giao ban', effectiveTemplateId: 'template', templateReadiness: { published: true, attendanceReady: true },
  attendanceEnabled: true, manageRoomWifi: true, wifiStatus: { status: 'active' }, ssid: 'WIFI PHÒNG HỌP', unifiSite: 'default', wlanConfId: 'ssid',
  targetApMacs: ['a4:f8:ff:32:b4:b7', 'a4:f8:ff:32:c5:58'],
  targetAps: [{ mac: 'a4:f8:ff:32:b4:b7', name: 'PHÒNG HỌP T11 - 2' }, { mac: 'a4:f8:ff:32:c5:58', name: 'PHÒNG HỌP T11 - 1' }],
  formSchema: DEFAULT_FORM_FIELDS, nameFieldKey: 'fullname', idFieldKey: 'fullname', dialogTitle: 'Điểm danh', confirmButtonText: 'Xác nhận', successMessage: 'Đã điểm danh',
  warningThresholdMinutes: 10, breaks: [],
  stats: { totalRegistered: 4, presentCount: 2, temporaryAbsentCount: 1, alertAbsentCount: 1, unknownCount: 0, totalWarnings: 1, unregisteredCount: 0, syncHealth: 'healthy', lastSyncTime: new Date(now).toISOString() },
  registrations: ['PRESENT', 'PRESENT', 'TEMPORARY_ABSENT', 'ALERT_ABSENT'].map((status, i) => ({
    id: `r${i}`, sessionId: 'live', displayName: ['Nguyễn Văn A', 'Trần Thị B', 'Lê Văn C', 'Hoàng Văn E'][i], identityValue: `NV00${i}`,
    primaryMac: `aa:bb:cc:dd:ee:0${i}`, currentApMac: i < 2 ? 'a4:f8:ff:32:b4:b7' : null, status, currentRssi: i < 2 ? -58 : null,
    absentStartedAt: status === 'PRESENT' ? null : new Date(now - 4 * 60_000).toISOString(),
    formAnswers: { fullname: 'x', department: 'Ban Biên tập' }, totalPresentSeconds: 4800, totalAbsentSeconds: 240, totalUnknownSeconds: 0,
    warningCount: 0, firstSeenAt: new Date(now - 85 * 60_000).toISOString(), lastSeenAt: new Date(now).toISOString(), createdAt: new Date(now).toISOString(), intervals: [],
  })),
  logs: [{ id: 'l1', message: 'Bắt đầu buổi họp', createdAt: new Date(now - 85 * 60_000).toISOString(), type: 'SESSION_START' }],
  unregisteredClients: [], guestClients: [],
};

async function mock(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('token', `audit.${btoa(JSON.stringify({ exp: 4102444800 }))}.audit`);
    localStorage.setItem('username', 'audit');
    localStorage.setItem('theme', value);
  }, theme);
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ json: { success: true, data: { id: 'audit', username: 'audit', role: 'ADMIN' } } });
    if (path === '/api/attendance/sessions') return route.fulfill({ json: { success: true, data: [meeting], meta: { page: 1, limit: 25, total: 1, totalPages: 1 } } });
    if (path === '/api/attendance/sessions/live') return route.fulfill({ json: { success: true, data: meeting } });
    if (path.endsWith('/stream')) return route.fulfill({ status: 204, body: '' });
    const days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${17 + i}`, label: `${17 + i}/11`, logins: 120 + i * 9, uniqueUsers: 80 + i * 5, newUsers: 10 + i }));
    if (path === '/api/dashboard') return route.fulfill({ json: { success: true, data: { stats: { templates: 6, campaigns: 4, activeCampaigns: 2, totalUsers: 1284, todayLogins: 183 }, charts: { dailyGrowth: days }, recentLogs: [] } } });
    if (path === '/api/reports') return route.fulfill({ json: { success: true, data: {
      updatedAt: new Date(now).toISOString(),
      summary: { totalCampaigns: 4, activeCampaigns: 2, totalLogins: 1200, avgDailyLogins: 171, uniqueVisitors: 640, allTimeLogins: 48000, totalWifiUsers: 5200, totalMeetings: 12, avgAttendanceRate: 91, totalMeetingAttendees: 640, onlineAPs: 74, totalAPs: 75 },
      charts: { dailyGrowth: days, hourlyActivity: Array.from({ length: 24 }, (_, h) => ({ hour: h, label: `${h}h`, logins: h > 7 && h < 18 ? 40 : 4 })), topCampaigns: [], ssidUsage: [{ ssid: 'NXBST-2026', visits: 900, percentage: 75 }, { ssid: 'WIFI PHÒNG HỌP', visits: 300, percentage: 25 }], meetingSessions: [], topAPs: [] },
      recentLogs: [] } } });
    const sub = new URL(route.request().url()).searchParams.get('type');
    const ok = (data: unknown) => route.fulfill({ json: { success: true, data } });
    if (path === '/api/campaigns') return route.fulfill({ json: { success: true, data: [
      { id: 'c1', name: 'Giới thiệu sách mới tháng 11', ssid: 'NXBST-2026', templateId: 't1', startTime: new Date(now - 86_400_000 * 10).toISOString(), endTime: new Date(now + 86_400_000 * 20).toISOString(), active: true, portalEnabled: true, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), template: { id: 't1', name: 'Website Nhà xuất bản', status: 'PUBLISHED' }, _count: { logs: 48210 } },
      { id: 'c2', name: 'Hội nghị giao ban quý IV', ssid: 'WIFI PHÒNG HỌP', templateId: 't2', startTime: new Date(now - 86_400_000).toISOString(), endTime: new Date(now + 86_400_000).toISOString(), active: false, portalEnabled: true, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), template: { id: 't2', name: 'Mẫu giao ban', status: 'DRAFT' }, _count: { logs: 640 } },
    ], meta: { page: 1, limit: 20, total: 2, totalPages: 1 } } });
    if (path === '/api/mikrotik/firewall') return ok({
      filterRules: [
        { id: '*1', chain: 'forward', action: 'accept', protocol: 'tcp', srcAddress: '192.168.20.0/24', dstPort: '443', bytes: 182_000_000, packets: 140_000, comment: 'Khách ra Internet', disabled: false },
        { id: '*2', chain: 'forward', action: 'drop', srcAddress: '192.168.20.0/24', dstAddress: '192.168.0.0/22', bytes: 1_200_000, packets: 900, comment: 'Chặn khách vào LAN', disabled: false },
      ],
      natRules: [{ id: '*3', chain: 'srcnat', action: 'masquerade', outInterface: 'pppoe-out1', bytes: 9_400_000_000, packets: 7_100_000, disabled: false }],
      addressLists: [{ id: '*4', list: 'guest_authorized', address: '192.168.20.132', comment: 'Hotspot', disabled: false }],
    });
    if (path === '/api/mikrotik/hotspot') return ok({ profiles: [], userProfiles: [], servers: [], users: [], bindings: [],
      active: [{ id: '*a1', user: 'T-b6:d9:3f', address: '192.168.20.132', macAddress: 'B6:D9:3F:E0:E3:4F', uptime: '1h12m', bytesIn: 120_000_000, bytesOut: 18_000_000, server: 'hs-guest' }] });
    if (path === '/api/mikrotik/ip') return ok({ dhcpServers: [], routes: [], arp: [], pools: [],
      addresses: [{ id: '*1', address: '192.168.20.1/22', network: '192.168.20.0', interface: 'vlan20', dynamic: false, disabled: false, comment: 'Khách' }],
      dhcpLeases: [{ id: '*l1', address: '192.168.20.132', macAddress: 'B6:D9:3F:E0:E3:4F', hostName: 'iPhone', server: 'dhcp-guest', status: 'bound', expiresAfter: '3h40m', dynamic: true, blocked: false, disabled: false }] });
    if (path === '/api/mikrotik/interfaces') return ok([
      { id: '*1', name: 'sfp-sfpplus1', type: 'ether', disabled: false, running: true, rxByte: 9e11, txByte: 3e11, comment: 'Trục CORE' },
      { id: '*2', name: 'vlan20', type: 'vlan', disabled: false, running: true, rxByte: 2e11, txByte: 8e11, comment: 'Khách' },
    ]);
    if (path === '/api/mikrotik/queues') return ok([]);
    if (path === '/api/mikrotik/system' || path === '/api/mikrotik/overview' || path === '/api/unifi/overview') return route.fulfill({ json: { success: false, error: 'Nguồn thử nghiệm không có dữ liệu' } });
    if (path === '/api/unifi/settings') return ok(sub === 'health' ? { subsystems: [] } : sub === 'topology' ? { nodes: [], links: [], summary: { gateways: 1, switches: 6, accessPoints: 75, networks: 4, clients: 183 } } : []);
    if (path === '/api/network/connections') {
      const provider = new URL(route.request().url()).searchParams.get('provider');
      const rows = [
        { id: 'mt1', provider: 'MIKROTIK', name: 'Router 1', baseUrl: 'https://192.168.0.2', isDefault: true, status: 'online', hasCredentials: true, config: {} },
        { id: 'uf1', provider: 'UNIFI', name: 'UniFi Controller', baseUrl: 'https://192.168.1.253:8443', isDefault: true, status: 'online', hasCredentials: true, config: { site: 'default' } },
      ];
      return route.fulfill({ json: { success: true, data: provider ? rows.filter((r) => r.provider === provider) : rows, encryptionConfigured: true } });
    }
    if (path === '/api/unifi/info') return route.fulfill({ json: { success: true, data: [{ name: 'default', desc: 'Default' }] } });
    if (path === '/api/monitor/overview') return route.fulfill({ json: { success: true, data: { targets: [], allTargets: [], connections: [], sites: [], collector: { quality: 'fresh', at: new Date(now).toISOString() } } } });
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

const routes = [
  '/admin', '/admin/monitor', '/admin/attendance', '/admin/attendance/live', '/admin/campaigns', '/admin/campaigns/new', '/admin/reports',
  '/admin/mikrotik', '/admin/mikrotik/interfaces', '/admin/mikrotik/ip', '/admin/mikrotik/firewall', '/admin/mikrotik/hotspot', '/admin/mikrotik/queues', '/admin/mikrotik/manage',
  '/admin/unifi', '/admin/unifi/devices', '/admin/unifi/clients', '/admin/unifi/ssids', '/admin/unifi/networks', '/admin/unifi/firewall', '/admin/unifi/exempt-devices', '/admin/unifi/settings',
];
const viewports = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of viewports) {
    test(`${theme} ${viewport.name}: admin screens fit without overflow or sub-12px text`, async ({ page }) => {
      test.setTimeout(600_000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await mock(page, theme);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      for (const route of routes) {
        errors.length = 0;
        await page.goto(route);

        await expect(page.locator('#admin-main')).toBeVisible({ timeout: 30_000 });
        await page.waitForTimeout(800);
        const report = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const small = Array.from(document.querySelectorAll('.admin-shell *'))
            .filter((el) => !el.closest('.portal-page, .react-flow, .meeting-present, svg') && el.getClientRects().length)
            .filter((el) => Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
            .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
            .map((el) => `${getComputedStyle(el).fontSize} "${el.textContent?.trim().slice(0, 30)}"`);
          return { overflow, small: small.slice(0, 10) };
        });
        await page.screenshot({ path: `.tmp/ui-responsive/${theme}-${viewport.name}${route.replace(/\//g, '_')}.png`, fullPage: true });
        expect(errors, `${route} lỗi trang`).toEqual([]);
        expect(report.overflow, `${route} cuộn ngang`).toBeLessThanOrEqual(1);
        expect(report.small, `${route} có chữ dưới 12px`).toEqual([]);
      }
    });
  }
}
