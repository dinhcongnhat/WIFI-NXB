import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
/** WIFI PHÒNG HỌP behind MikroTik Hotspot `hs-meeting` (VLAN 11 = location proof). */
const mocks = vi.hoisted(() => ({ db: {
  attendanceSession: { findMany: vi.fn() }, attendanceRegistration: { findFirst: vi.fn() },
  campaign: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  template: { findUnique: vi.fn(), findFirst: vi.fn() }, systemSetting: { findUnique: vi.fn() },
}, guest: vi.fn(async () => false) }));
vi.mock('@/lib/prisma', () => ({ prisma: mocks.db }));
vi.mock('@/lib/redis', () => ({ redis: {} }));
vi.mock('@/lib/attendance/meeting-guests', () => ({ hasMeetingGuestAdmission: mocks.guest }));
import { effectiveHotspotCampaigns } from '@/lib/network/campaign-hotspot';
import { readPortalSessionId, resolvePortalAccess, resolvePortalRuntime } from '@/lib/attendance/runtime';
import { assertManagedMeetingAdmission } from '@/lib/attendance/meeting-admission';
import { roomBroadcastObserved } from '@/lib/attendance/meeting-wifi-worker';
import { gatewaySessionDeadline } from '@/lib/network/hotspot-gateway';

const now = new Date();
const roomAp = 'a4:f8:ff:32:b4:b7';
const published = { id: 'meeting-template', publishedRevisionId: 'meeting-revision', publishedRevision: { id: 'meeting-revision', layoutJson: { elements: [{ type: 'attendance_gate', enabled: true }] } } };
const meeting = { id: '6eff6959-5ad8-49b7-b214-bdf8edfae438', name: 'Họp 9h', ssid: 'WIFI PHÒNG HỌP', unifiSite: 'default', wlanConfId: 'room-wlan', campaignId: null, templateId: published.id, template: published, campaign: null, status: 'ACTIVE', startTime: new Date(now.getTime() - 600000), endTime: new Date(now.getTime() + 3 * 3600000), targetApMacs: [roomAp], formSchema: [], createdAt: now, updatedAt: now };
// Exactly what /api/portal passes for a VLAN 11 client: no AP, no UniFi site, the hotspot server.
const gatewayContext = { ssid: 'WIFI PHÒNG HỌP', mac: 'aa:bb:cc:dd:ee:ff', apMac: '', unifiSite: '', gateway: 'hs-meeting' };
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('HOTSPOT_GATEWAY_NETWORKS', '192.168.16.0/21=hs-guest=NXBST-2026;192.168.8.0/22=hs-meeting=WIFI PHÒNG HỌP');
  mocks.db.attendanceSession.findMany.mockImplementation(async () => [meeting]);
  mocks.db.attendanceRegistration.findFirst.mockResolvedValue(null);
  mocks.db.campaign.findMany.mockResolvedValue([]);
  mocks.db.campaign.findFirst.mockResolvedValue(null);
  mocks.db.campaign.findUnique.mockResolvedValue(null);
  mocks.db.template.findUnique.mockResolvedValue(published);
  mocks.db.template.findFirst.mockResolvedValue(null);
  mocks.db.systemSetting.findUnique.mockImplementation(async ({ where }: any) => where.key.startsWith('attendance:meeting:') ? { value: { version: 1, attendanceEnabled: true, manageRoomWifi: true } } : null);
});
afterEach(() => vi.unstubAllEnvs());

describe('meeting room on MikroTik Hotspot', () => {
  it('shows the attendance form to a VLAN 11 client without an AP MAC and signs the hotspot server', async () => {
    const runtime = await resolvePortalRuntime(mocks.db as any, gatewayContext);
    expect(runtime.attendanceSession?.id).toBe(meeting.id);
    expect(runtime.campaign?.id).toBe(`meeting_${meeting.id}`);
    expect(runtime.strictMeetingAttendanceRequired).toBe(true);
    expect(runtime.isAlreadyRegistered).toBe(false);
    expect(readPortalSessionId(runtime.portalSessionId)).toMatchObject({ gateway: 'hs-meeting', apMac: '', unifiSite: '', attendanceSessionId: meeting.id });
  });
  it('still hides the meeting from a non-gateway client that cannot prove the room AP', async () => {
    const runtime = await resolvePortalRuntime(mocks.db as any, { ...gatewayContext, gateway: undefined, unifiSite: 'default' });
    expect(runtime.attendanceSession).toBeNull();
  });
  it('accepts the signed token on the same hotspot server only', async () => {
    const runtime = await resolvePortalRuntime(mocks.db as any, gatewayContext);
    expect((await resolvePortalAccess(mocks.db as any, gatewayContext, runtime.portalSessionId))?.attendanceSession?.id).toBe(meeting.id);
    expect(await resolvePortalAccess(mocks.db as any, { ...gatewayContext, gateway: 'hs-guest' }, runtime.portalSessionId)).toBeNull();
  });
  it('refuses Internet until attendance is submitted, then admits the registered device', async () => {
    const scope = { campaignId: `meeting_${meeting.id}`, site: 'default', ssid: 'WIFI PHÒNG HỌP', mac: gatewayContext.mac, apMac: '', gateway: true };
    await expect(assertManagedMeetingAdmission(scope)).rejects.toMatchObject({ status: 403 });
    mocks.db.attendanceRegistration.findFirst.mockResolvedValue({ id: 'reg-1' });
    await expect(assertManagedMeetingAdmission(scope)).resolves.toBe(true);
  });
  it('grants until the meeting ends (no 240-minute cut during a long meeting)', () => {
    expect(gatewaySessionDeadline({ campaignId: `meeting_${meeting.id}`, campaignEnd: meeting.endTime.getTime(), mac: gatewayContext.mac, authorizedAt: now.getTime() }, null)).toBe(meeting.endTime.getTime());
  });
  it('never lets the UniFi guest worker adopt the room WLAN', async () => {
    expect((await effectiveHotspotCampaigns(now)).some(c => c.ssid === 'WIFI PHÒNG HỌP')).toBe(false);
  });
  it('confirms room broadcast with the UniFi guest portal OFF', () => {
    const fresh = Math.floor(Date.now() / 1000);
    const device = (vap: Record<string, unknown>) => ({ mac: roomAp, state: 1, last_seen: fresh, vap_table: [{ wlanconf_id: 'room-wlan', up: true, state: 'RUN', ...vap }] });
    const suppressed = ['a4:f8:ff:32:d0:b0', '70:a7:41:eb:a1:49'].map(mac => ({ mac, state: 1, last_seen: fresh, vap_table: [{ wlanconf_id: 'daily', up: false, state: 'DOWN' }] }));
    expect(roomBroadcastObserved([device({ is_guest: false }), ...suppressed], 'room-wlan', 'daily')).toBe(true);
    expect(roomBroadcastObserved([device({ is_guest: true }), ...suppressed], 'room-wlan', 'daily')).toBe(false);
  });
});
