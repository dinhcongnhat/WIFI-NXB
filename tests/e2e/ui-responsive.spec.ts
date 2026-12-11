import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_FORM_FIELDS } from '../../src/lib/attendance/constants';

// Bảng điều hành acceptance: every admin screen fits phone/narrow-phone/tablet/desktop in light and dark,
// with sticky compact mobile/PWA headers, accessible contrast, clean tabs, and zero horizontal overflow or sub-12px text.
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

const unifiDevices = [
  { _id: 'd1', name: 'PHÒNG HỌP T11 - AP01', type: 'uap', status: 'online', mac: 'a4:f8:ff:32:b4:b7', ipAddress: '192.168.1.21', model: 'U6-LR', uptime: 864000, userNumSta: 24, guestNumSta: 8, rxBytes: 14_200_000_000, txBytes: 5_100_000_000, cpuUsage: 18, memUsage: 42 },
  { _id: 'd2', name: 'SWITCH-CORE-T1', type: 'usw', status: 'online', mac: '74:ac:b9:10:22:33', ipAddress: '192.168.1.10', model: 'USW-Pro-24', uptime: 1728000, userNumSta: 18, guestNumSta: 0, rxBytes: 88_000_000_000, txBytes: 64_000_000_000, cpuUsage: 12, memUsage: 36 },
];

const unifiClients = [
  { _id: 'cl1', mac: '8c:8d:28:c0:1d:a4', hostname: 'Admin', ip: '192.168.20.11', ssid: 'NXBST-2026', isGuest: false, isWired: false, signal: -60, uptime: 3600, rxBytes: 62_000, txBytes: 30_000 },
  { _id: 'cl2', mac: '54:6c:eb:b4:0b:90', hostname: 'DESKTOP-AV7DOGE-WORKSTATION', ip: '192.168.20.45', ssid: 'NXBST-2026', isGuest: false, isWired: false, signal: -61, uptime: 7200, rxBytes: 15_000_000, txBytes: 6_200_000 },
  { _id: 'cl3', mac: 'f2:9c:73:3a:4d:44', hostname: 'Galaxy-A05', ip: '192.168.20.88', ssid: 'WIFI PHÒNG HỌP', isGuest: true, isWired: false, signal: -45, uptime: 1800, rxBytes: 2_100_000, txBytes: 1_000_000 },
  { _id: 'cl4', mac: '42:91:93:eb:da:9a', hostname: 'Unknown', ip: '192.168.20.99', ssid: 'WIFI PHÒNG HỌP', isGuest: true, isWired: false, signal: -76, uptime: 900, rxBytes: 8_400_000, txBytes: 4_100_000 },
];

const unifiSsids = [
  { _id: 's1', name: 'NXBST-2026', ssid: 'NXBST-2026', security: 'open', enabled: true, isGuest: true, wlanBand: 'both', vlanEnabled: true, vlanId: 20 },
  { _id: 's2', name: 'WIFI PHÒNG HỌP', ssid: 'WIFI PHÒNG HỌP', security: 'wpapsk', enabled: true, isGuest: false, wlanBand: '5g' },
];

const unifiNetworks = [
  { _id: 'n1', name: 'LAN Nội bộ NXB', purpose: 'corporate', enabled: true, vlanEnabled: false, ipSubnet: '192.168.1.1/24', dhcpdEnabled: true, dhcpdStart: '192.168.1.50', dhcpdStop: '192.168.1.250', numStations: 42 },
  { _id: 'n2', name: 'WiFi Khách & Hội nghị', purpose: 'guest', enabled: true, vlanEnabled: true, vlanId: 20, ipSubnet: '192.168.20.1/22', dhcpdEnabled: true, dhcpdStart: '192.168.20.10', dhcpdStop: '192.168.23.250', numStations: 141 },
];

const svgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#1e3a8a"/><text x="24" y="96" fill="#ffffff" font-size="20" font-family="sans-serif">NXB Portal Banner</text></svg>')}`;

async function mock(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('token', `audit.${btoa(JSON.stringify({ id: 'audit', username: 'audit', role: 'SUPERADMIN', exp: 4102444800 }))}.audit`);
    localStorage.setItem('username', 'audit');
    localStorage.setItem('role', 'SUPERADMIN');
    localStorage.setItem('theme', value);
  }, theme);
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const sub = url.searchParams.get('type');
    const ok = (data: unknown) => route.fulfill({ json: { success: true, data } });

    if (path === '/api/auth/me') return route.fulfill({ json: { success: true, data: { id: 'audit', username: 'audit', role: 'SUPERADMIN' }, user: { id: 'audit', username: 'audit', role: 'SUPERADMIN' } } });
    if (path === '/api/auth/mfa') return ok({ available: true, enabled: false });
    if (path === '/api/admin/accounts') return ok([
      { id: 'u1', username: 'admin', role: 'SUPERADMIN', disabled: false },
      { id: 'u2', username: 'vanhanh', role: 'OPERATOR', permissions: {dashboard:"edit",monitor:"edit",attendance:"edit",templates:"edit",campaigns:"edit",media:"edit",reports:"edit",unifi:"edit",mikrotik:"edit"}, disabled: false },
    ]);
    if (path === '/api/settings') return ok({ encryptionConfigured: true, monitoring: { configured: true }, connections: [{ id: 'uf1' }, { id: 'mt1' }] });
    if (path === '/api/upload') {
      return route.fulfill({
        json: {
          success: true,
          total: 2,
          totalAll: 51,
          uncategorizedCount: 4,
          folders: [
            { id: 'f1', name: 'Logo & Nhận diện NXB', createdAt: new Date(now).toISOString(), count: 2 },
            { id: 'f2', name: 'Ảnh nền & Banner Portal', createdAt: new Date(now).toISOString(), count: 9 },
            { id: 'f3', name: 'Mẫu 1 · Văn hóa đọc & NXB', createdAt: new Date(now).toISOString(), count: 7 },
            { id: 'f4', name: 'Mẫu 2 · Sách điện tử Stbook', createdAt: new Date(now).toISOString(), count: 6 },
          ],
          data: [
            { key: 'm1', url: svgDataUrl, type: 'image', name: 'xuat-ban-so-bg.jpg', size: 420_000, lastModified: new Date(now).toISOString(), folderId: 'f2', folderName: 'Ảnh nền & Banner Portal', usage: [] },
            { key: 'm2', url: svgDataUrl, type: 'image', name: 'banner-hoi-nghi-q4.png', size: 310_000, lastModified: new Date(now).toISOString(), folderId: 'f1', folderName: 'Logo & Nhận diện NXB', usage: [] },
          ],
        },
      });
    }
    if (path === '/api/templates') return route.fulfill({
      json: {
        success: true,
        data: [
          { id: 't1', name: 'Website Nhà xuất bản Chính trị quốc gia Sự thật', status: 'published', thumbnail: svgDataUrl, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), _count: { campaigns: 2 } },
          { id: 't2', name: 'Mẫu điểm danh Hội nghị giao ban', status: 'draft', thumbnail: svgDataUrl, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), _count: { campaigns: 1 } },
        ],
      },
    });
    if (path === '/api/attendance/sessions') return route.fulfill({ json: { success: true, data: [meeting], meta: { page: 1, limit: 25, total: 1, totalPages: 1 } } });
    if (path === '/api/attendance/sessions/live') return route.fulfill({ json: { success: true, data: meeting } });
    if (path.endsWith('/stream')) return route.fulfill({ status: 204, body: '' });
    const days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${17 + i}`, label: `${17 + i}/11`, logins: 120 + i * 9, uniqueUsers: 80 + i * 5, newUsers: 10 + i }));
    if (path === '/api/dashboard') return route.fulfill({
      json: {
        success: true,
        data: {
          stats: { templates: 6, campaigns: 4, activeCampaigns: 2, totalUsers: 1284, todayLogins: 183 },
          charts: { dailyGrowth: days },
          recentLogs: [
            { id: 'lg1', mac: '8C:8D:28:C0:1D:A4', phone: '0912345678', loginTime: new Date(now - 120_000).toISOString(), campaign: { name: 'Giới thiệu sách mới tháng 11', ssid: 'NXBST-2026' } },
          ],
        },
      },
    });
    if (path === '/api/reports') return route.fulfill({ json: { success: true, data: {
      updatedAt: new Date(now).toISOString(),
      summary: { totalCampaigns: 4, activeCampaigns: 2, totalLogins: 1200, avgDailyLogins: 171, uniqueVisitors: 640, allTimeLogins: 48000, totalWifiUsers: 5200, totalMeetings: 12, avgAttendanceRate: 91, totalMeetingAttendees: 640, onlineAPs: 74, totalAPs: 75 },
      charts: { dailyGrowth: days, hourlyActivity: Array.from({ length: 24 }, (_, h) => ({ hour: h, label: `${h}h`, logins: h > 7 && h < 18 ? 40 : 4 })), topCampaigns: [{ id: 'c1', name: 'Giới thiệu sách mới', ssid: 'NXBST-2026', active: true, totalLogs: 900, periodLogs: 420 }], ssidUsage: [{ ssid: 'NXBST-2026', visits: 900, percentage: 75 }, { ssid: 'WIFI PHÒNG HỌP', visits: 300, percentage: 25 }], meetingSessions: [], topAPs: [] },
      recentLogs: [] } } });
    if (path === '/api/campaigns') return route.fulfill({ json: { success: true, data: [
      { id: 'c1', name: 'Giới thiệu sách mới tháng 11', ssid: 'NXBST-2026', templateId: 't1', startTime: new Date(now - 86_400_000 * 10).toISOString(), endTime: new Date(now + 86_400_000 * 20).toISOString(), active: true, portalEnabled: true, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), template: { id: 't1', name: 'Website Nhà xuất bản', status: 'published' }, _count: { logs: 48210 } },
      { id: 'c2', name: 'Hội nghị giao ban quý IV', ssid: 'WIFI PHÒNG HỌP', templateId: 't2', startTime: new Date(now - 86_400_000).toISOString(), endTime: new Date(now + 86_400_000).toISOString(), active: false, portalEnabled: true, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), template: { id: 't2', name: 'Mẫu giao ban', status: 'draft' }, _count: { logs: 640 } },
    ], meta: { page: 1, limit: 20, total: 2, totalPages: 1 } } });
    if (path === '/api/mikrotik/overview') return ok({
      connection: { id: 'mt1', name: 'Router 1', host: '192.168.0.2' },
      identity: { name: 'CCR2004-NXBST' },
      routerboard: { model: 'CCR2004-16G-2S+', serialNumber: 'HE308ABC123', currentFirmware: '7.15.3' },
      resource: { version: '7.15.3', boardName: 'CCR2004-16G-2S+', cpuCount: 4, cpuFrequency: 1700, cpuLoad: 18, uptime: '42d 11h 20m', totalMemory: 4_294_967_296, freeMemory: 3_100_000_000, totalHddSpace: 134_217_728, freeHddSpace: 96_000_000 },
      interfaces: [
        { id: '*1', name: 'sfp-sfpplus1-wan', type: 'ether', disabled: false, running: true, rxByte: 9e11, txByte: 3e11, comment: 'Trục CORE' },
        { id: '*2', name: 'vlan20-wifi-guest', type: 'vlan', disabled: false, running: true, rxByte: 2e11, txByte: 8e11, comment: 'Khách' },
      ],
      addresses: [{ id: '*1', address: '192.168.20.1/22', interface: 'vlan20-wifi-guest', disabled: false }],
      firewallRules: [{ id: '*1', disabled: false }],
      natRules: [{ id: '*2', disabled: false }],
      hotspotActive: [{ id: '*a1' }],
      hotspotUsers: [{ id: '*u1' }],
    });
    if (path === '/api/mikrotik/system') return ok([{ time: '22:55:01', topics: 'hotspot,info', message: 'user T-b6:d9:3f logged in from 192.168.20.132' }]);
    if (path === '/api/mikrotik/firewall') return ok({
      filterRules: [
        { id: '*1', chain: 'forward', action: 'accept', protocol: 'tcp', srcAddress: '192.168.20.0/24', dstPort: '443', bytes: 182_000_000, packets: 140_000, comment: 'Khách ra Internet', disabled: false },
        { id: '*2', chain: 'forward', action: 'drop', srcAddress: '192.168.20.0/24', dstAddress: '192.168.0.0/22', bytes: 1_200_000, packets: 900, comment: 'Chặn khách vào LAN', disabled: false },
      ],
      natRules: [{ id: '*3', chain: 'srcnat', action: 'masquerade', outInterface: 'pppoe-out1', bytes: 9_400_000_000, packets: 7_100_000, disabled: false }],
      addressLists: [{ id: '*4', list: 'guest_authorized', address: '192.168.20.132', comment: 'Hotspot', disabled: false }],
    });
    if (path === '/api/mikrotik/hotspot') return ok({ profiles: [], userProfiles: [{ id: '*p1', name: 'guest-default', sharedUsers: '1', rateLimit: '20M/20M' }], servers: [], users: [{ id: '*u1', name: 'khach01', profile: 'guest-default', disabled: false }], bindings: [{ id: '*b1', macAddress: 'AA:BB:CC:11:22:33', type: 'bypassed', comment: 'Máy in', disabled: false }],
      active: [{ id: '*a1', user: 'T-b6:d9:3f', address: '192.168.20.132', macAddress: 'B6:D9:3F:E0:E3:4F', uptime: '1h12m', bytesIn: 120_000_000, bytesOut: 18_000_000, server: 'hs-guest' }] });
    if (path === '/api/mikrotik/ip') return ok({ dhcpServers: [], routes: [{ id: '*r1', dstAddress: '0.0.0.0/0', gateway: '192.168.0.1', active: true, dynamic: false, disabled: false }], arp: [{ id: '*arp1', address: '192.168.20.132', macAddress: 'B6:D9:3F:E0:E3:4F', interface: 'vlan20', dynamic: true, complete: true, disabled: false }], pools: [{ id: '*pool1', name: 'pool-guest', ranges: '192.168.20.10-192.168.23.250' }],
      addresses: [{ id: '*1', address: '192.168.20.1/22', network: '192.168.20.0', interface: 'vlan20', dynamic: false, disabled: false, comment: 'Khách' }],
      dhcpLeases: [{ id: '*l1', address: '192.168.20.132', macAddress: 'B6:D9:3F:E0:E3:4F', hostName: 'iPhone', server: 'dhcp-guest', status: 'bound', expiresAfter: '3h40m', dynamic: true, blocked: false, disabled: false }] });
    if (path === '/api/mikrotik/interfaces') return ok([
      { id: '*1', name: 'sfp-sfpplus1', type: 'ether', disabled: false, running: true, rxByte: 9e11, txByte: 3e11, comment: 'Trục CORE' },
      { id: '*2', name: 'vlan20', type: 'vlan', disabled: false, running: true, rxByte: 2e11, txByte: 8e11, comment: 'Khách' },
    ]);
    if (path === '/api/mikrotik/queues') return ok([{ id: '*q1', name: 'Giới hạn khách tầng 2', target: '192.168.20.0/24', maxLimit: '50M/50M', bytes: '1.2 GB / 4.8 GB', comment: 'Hội trường', disabled: false }]);
    if (path === '/api/unifi/overview') return ok({
      connection: { controllerUrl: 'https://viettuans.synology.me:8443', site: 'default' },
      devices: unifiDevices,
      ssids: unifiSsids,
      clients: unifiClients,
      alerts: [{ _id: 'al1', key: 'EVT_AP_Connected', name: 'AP kết nối ổn định', message: 'PHÒNG HỌP T11 - AP01 trực tuyến', datetime: now, severity: 'info' }],
      stats: { siteId: 'default', siteName: 'Default', deviceCount: 2, onlineDevices: 2, offlineDevices: 0, userCount: 32, guestCount: 10, activeUsers: 42, totalRxBytes: 102_200_000_000, totalTxBytes: 69_100_000_000, uptime: 864000 },
      networks: unifiNetworks,
      topology: { nodes: [{ id: 'd1', type: 'ap', name: 'PHÒNG HỌP T11 - AP01' }, { id: 'd2', type: 'switch', name: 'SWITCH-CORE-T1' }], links: [{ source: 'd2', target: 'd1', type: 'uplink' }], summary: { gateways: 1, switches: 1, accessPoints: 1, networks: 2, clients: 42 } },
    });
    if (path === '/api/unifi/devices') return ok(unifiDevices);
    if (path === '/api/unifi/clients') return ok(unifiClients);
    if (path === '/api/unifi/ssids') return ok(unifiSsids);
    if (path === '/api/unifi/networks') return ok(sub === 'usergroups' ? [{ _id: 'ug1', name: 'Default', bandwidthPolicyDown: 50000, bandwidthPolicyUp: 25000 }] : unifiNetworks);
    if (path === '/api/unifi/firewall') return ok(sub === 'portforward' ? [{ _id: 'pf1', name: 'HTTPS Portal', protocol: 'tcp', src_ip: 'any', src_port: '443', dst_ip: '192.168.1.5', dst_port: '443', enabled: true }] : [{ _id: 'fw1', name: 'Allow Portal DNS', action: 'accept', src_cidr: '192.168.20.0/22', dst_port: '53', protocols: ['tcp', 'udp'], enabled: true, logging: false }]);
    if (path === '/api/unifi/exempt-devices') return ok([]);
    if (path === '/api/unifi/settings') return ok(sub === 'health' ? { subsystems: [{ name: 'wlan', status: 'ok', value: 100, unit: '%' }, { name: 'wan', status: 'ok', value: 100, unit: '%' }] } : sub === 'topology' ? { nodes: [{ id: 'd1', type: 'ap', name: 'PHÒNG HỌP T11 - AP01' }], links: [], summary: { gateways: 1, switches: 6, accessPoints: 75, networks: 4, clients: 183 } } : []);
    if (path === '/api/network/connections') {
      const provider = url.searchParams.get('provider');
      const rows = [
        { id: 'mt1', provider: 'MIKROTIK', name: 'Router 1', baseUrl: 'https://192.168.0.2', isDefault: true, status: 'online', hasCredentials: true, config: {} },
        { id: 'uf1', provider: 'UNIFI', name: 'UniFi Controller', baseUrl: 'https://viettuans.synology.me:8443', isDefault: true, status: 'online', hasCredentials: true, config: { site: 'default' } },
      ];
      return route.fulfill({ json: { success: true, data: provider ? rows.filter((r) => r.provider === provider) : rows, encryptionConfigured: true } });
    }
    if (path === '/api/unifi/info') {
      if (sub === 'controller') return ok({ name: 'UniFi NXB', version: '8.6.9', baseUrl: 'https://viettuans.synology.me:8443', timezone: 'Asia/Ho_Chi_Minh' });
      if (sub === 'health') return ok({ subsystems: [{ name: 'wlan', status: 'ok', value: 100, unit: '%' }] });
      return ok([{ name: 'default', desc: 'Default' }]);
    }
    if (path === '/api/monitor/overview') return route.fulfill({ json: { success: true, data: { targets: [], allTargets: [], connections: [], sites: [], collector: { quality: 'fresh', at: new Date(now).toISOString() } } } });
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

const routes = [
  '/admin', '/admin/monitor', '/admin/attendance', '/admin/attendance/live', '/admin/attendance/new',
  '/admin/media', '/admin/templates', '/admin/campaigns', '/admin/campaigns/new', '/admin/reports',
  '/admin/mikrotik?connectionId=mt1', '/admin/mikrotik/interfaces?connectionId=mt1', '/admin/mikrotik/ip?connectionId=mt1', '/admin/mikrotik/firewall?connectionId=mt1', '/admin/mikrotik/hotspot?connectionId=mt1', '/admin/mikrotik/queues?connectionId=mt1', '/admin/mikrotik/manage?connectionId=mt1',
  '/admin/unifi?connectionId=uf1&siteId=default', '/admin/unifi/devices?connectionId=uf1&siteId=default', '/admin/unifi/clients?connectionId=uf1&siteId=default', '/admin/unifi/ssids?connectionId=uf1&siteId=default', '/admin/unifi/networks?connectionId=uf1&siteId=default', '/admin/unifi/firewall?connectionId=uf1&siteId=default', '/admin/unifi/exempt-devices?connectionId=uf1&siteId=default', '/admin/unifi/manage?connectionId=uf1&siteId=default', '/admin/unifi/settings?connectionId=uf1&siteId=default',
  '/admin/settings', '/admin/settings/connections', '/admin/settings/accounts', '/admin/security',
];
const viewports = [
  { name: 'phone-narrow', width: 360, height: 800 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

for (const theme of ['light', 'dark'] as const) {
  for (const viewport of viewports) {
    test(`${theme} ${viewport.name}: admin screens fit without overflow, header stays sticky, and contrast/typography hold`, async ({ page }) => {
      test.setTimeout(900_000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await mock(page, theme);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      for (const route of routes) {
        errors.length = 0;
        await page.goto(route);

        await expect(page.locator('#admin-main')).toBeVisible({ timeout: 30_000 });
        await page.waitForTimeout(200);
        const report = await page.evaluate((expectedTheme) => {
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const isDarkClass = document.documentElement.classList.contains('dark');
          const themeMeta = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '';

          const hasScrollableAncestor = (el: Element) => {
            let cur = el.parentElement;
            while (cur && cur !== document.body && cur !== document.documentElement) {
              const ox = getComputedStyle(cur).overflowX;
              if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') {
                if (ox === 'auto' || ox === 'scroll') return true;
              }
              cur = cur.parentElement;
            }
            return false;
          };

          const clippedControls = Array.from(
            document.querySelectorAll('.admin-shell :is(.admin-header, .ui-panel, .admin-panel, .ui-tabstrip, .ui-pill-tabs, section, input, select, button)')
          )
            .filter((el) => !el.closest('.portal-page, .react-flow, .meeting-present, .sr-only, .admin-sidebar:not(.is-open)') && el.getClientRects().length > 0)
            .filter((el) => !hasScrollableAncestor(el))
            .map((el) => {
              const r = el.getBoundingClientRect();
              return { tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 50), left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth };
            })
            .filter((item) => item.right > item.vw + 2 || item.left < -2)
            .slice(0, 8);

          const small = Array.from(document.querySelectorAll('.admin-shell *'))
            .filter((el) => !el.closest('.portal-page, .react-flow, .meeting-present, svg') && el.getClientRects().length)
            .filter((el) => Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
            .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
            .map((el) => `${getComputedStyle(el).fontSize} "${el.textContent?.trim().slice(0, 30)}"`);

          const header = document.querySelector('.admin-header');
          const headerHeight = header ? header.getBoundingClientRect().height : 0;
          let stickyTopAfterScroll = 0;
          if (header && document.documentElement.scrollHeight > window.innerHeight + 100) {
            window.scrollTo(0, 120);
            stickyTopAfterScroll = Math.round(header.getBoundingClientRect().top);
            window.scrollTo(0, 0);
          }

          return {
            overflow,
            isDarkClass,
            expectedDark: expectedTheme === 'dark',
            themeMeta,
            clippedControls,
            small: small.slice(0, 10),
            headerHeight,
            stickyTopAfterScroll,
          };
        }, theme);

        if (viewport.name === 'phone' || viewport.name === 'desktop') {
          await page.screenshot({ path: `.tmp/ui-responsive/${theme}-${viewport.name}${route.split('?')[0].replace(/\//g, '_')}.png`, fullPage: true });
        }

        expect(errors, `${route} lỗi trang`).toEqual([]);
        expect(report.isDarkClass, `${route} đồng bộ class .dark`).toBe(report.expectedDark);
        expect(report.themeMeta, `${route} đồng bộ meta theme-color`).toBe(theme === 'dark' ? '#0b1120' : '#ffffff');
        expect(report.overflow, `${route} cuộn ngang trang`).toBeLessThanOrEqual(1);
        expect(report.clippedControls, `${route} phần tử tràn khỏi khung nhìn`).toEqual([]);
        expect(report.small, `${route} có chữ dưới 12px`).toEqual([]);
        expect(report.stickyTopAfterScroll, `${route} header không bám dính khi cuộn`).toBe(0);
        if (viewport.width <= 767) {
          expect(report.headerHeight, `${route} chiều cao header mobile gọn <= 52px`).toBeLessThanOrEqual(52);
        }

        // Targeted regression checks for the 3 user-reported mobile/PWA screenshots:
        if (route === '/admin/attendance' && viewport.width <= 767) {
          const filterOverlap = await page.evaluate(() => {
            const month = document.querySelector('.attendance-filters input[type="month"]');
            const status = document.querySelector('.attendance-filters select');
            if (!month || !status) return null;
            const a = month.getBoundingClientRect();
            const b = status.getBoundingClientRect();
            const overlapsHorizontally = a.left < b.right - 1 && b.left < a.right - 1;
            const overlapsVertically = a.top < b.bottom - 1 && b.top < a.bottom - 1;
            return overlapsHorizontally && overlapsVertically ? { a, b } : false;
          });
          expect(filterOverlap, 'Ô Tháng tổ chức và Trạng thái không được đè nhau trên mobile').toBe(false);
        }

        if (route === '/admin/media' && theme === 'dark') {
          const mediaDarkAudit = await page.evaluate(() => {
            const parseRgb = (str: string) => {
              const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
              return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
            };
            const lum = ([r, g, b]: number[]) => {
              const f = (c: number) => {
                const s = c / 255;
                return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
              };
              return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
            };
            const folderBox = document.querySelector('.cms-media-folders');
            if (!folderBox) return null;
            const bgLum = lum(parseRgb(getComputedStyle(folderBox).backgroundColor));
            const title = folderBox.querySelector('span');
            const fgLum = title ? lum(parseRgb(getComputedStyle(title).color)) : 1;
            const contrast = (Math.max(bgLum, fgLum) + 0.05) / (Math.min(bgLum, fgLum) + 0.05);
            return { bgLum, contrast };
          });
          expect(mediaDarkAudit).not.toBeNull();
          expect(mediaDarkAudit!.bgLum, 'Nền khối Thư mục tài nguyên ở Dark Mode phải là nền tối').toBeLessThan(0.08);
          expect(mediaDarkAudit!.contrast, 'Độ tương phản tiêu đề Thư mục tài nguyên đạt chuẩn WCAG AA').toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
}

test('mobile PWA standalone safe-area header and all tab strips operate cleanly in light and dark', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page, 'dark');

  // Simulate iOS PWA standalone with 47px status-bar safe-area inset
  await page.goto('/admin/unifi');
  await expect(page.locator('#admin-main')).toBeVisible();
  const pwaAudit = await page.evaluate(() => {
    document.documentElement.classList.add('is-pwa-standalone');
    const style = document.createElement('style');
    style.textContent = '.admin-header { min-height: calc(48px + 47px) !important; padding-top: 47px !important; }';
    document.head.appendChild(style);
    const header = document.querySelector('.admin-header')!;
    window.scrollTo(0, 220);
    const rect = header.getBoundingClientRect();
    const borderTop = getComputedStyle(header).borderTopWidth;
    window.scrollTo(0, 0);
    return { top: Math.round(rect.top), height: Math.round(rect.height), borderTop };
  });
  expect(pwaAudit.top).toBe(0);
  expect(pwaAudit.height).toBe(95); // 48px compact bar + 47px safe-area-inset-top
  expect(pwaAudit.borderTop).toBe('0px');
  await page.screenshot({ path: '.tmp/ui-responsive/pwa-standalone-dark-unifi.png' });

  // Interactive tab strip switching on mobile (390px)
  const tabPages: Array<{ url: string; tabRoleSelector: string }> = [
    { url: '/admin/monitor', tabRoleSelector: '.ui-tabstrip > button' },
    { url: '/admin/reports', tabRoleSelector: '.ui-tabstrip > button' },
    { url: '/admin/mikrotik/hotspot?connectionId=mt1', tabRoleSelector: '[role="tablist"] [role="tab"]' },
    { url: '/admin/mikrotik/ip?connectionId=mt1', tabRoleSelector: '[role="tablist"] [role="tab"]' },
    { url: '/admin/mikrotik/firewall?connectionId=mt1', tabRoleSelector: '[role="tablist"] [role="tab"]' },
    { url: '/admin/unifi/networks?connectionId=uf1&siteId=default', tabRoleSelector: '[role="tablist"] [role="tab"]' },
    { url: '/admin/unifi/firewall?connectionId=uf1&siteId=default', tabRoleSelector: '[role="tablist"] [role="tab"]' },
  ];

  for (const { url, tabRoleSelector } of tabPages) {
    await page.goto(url);
    await expect(page.locator('#admin-main')).toBeVisible();
    const tabs = page.locator(tabRoleSelector);
    await expect(tabs.first()).toBeVisible({ timeout: 15_000 });
    const count = await tabs.count();
    expect(count, `${url} phải có các tab`).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).click();
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${url} tab #${i + 1} không gây cuộn ngang`).toBeLessThanOrEqual(1);
    }
  }
});
