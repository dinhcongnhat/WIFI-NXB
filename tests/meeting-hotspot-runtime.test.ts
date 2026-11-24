import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ db: {
  attendanceSession: { findMany: vi.fn() }, attendanceRegistration: { findFirst: vi.fn() },
  campaign: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  template: { findUnique: vi.fn(), findFirst: vi.fn() }, systemSetting: { findUnique: vi.fn() },
} }));
vi.mock('@/lib/prisma', () => ({ prisma: mocks.db }));
vi.mock('@/lib/redis', () => ({ redis: {} }));
import { effectiveHotspotCampaigns } from '@/lib/network/campaign-hotspot';
import { readPortalSessionId, resolvePortalAccess, resolvePortalRuntime } from '@/lib/attendance/runtime';
import { matchCampaign } from '@/lib/network/campaign-hotspot-policy';

const now = new Date('2026-11-03T08:00:00Z');
const roomAp = 'a4:f8:ff:32:b4:b7';
const context = { ssid: 'WIFI PHÒNG HỌP ', unifiSite: 'default', apMac: roomAp, mac: 'aa:bb:cc:dd:ee:ff' };
const published = { id: 'meeting-template', publishedRevisionId: 'meeting-revision', publishedRevision: { id: 'meeting-revision', layoutJson: { elements: [{ type: 'attendance_gate', enabled: true }] } } };
const meeting = { id: '6eff6959-5ad8-49b7-b214-bdf8edfae438', name: 'Họp tháng 11', ssid: 'WIFI PHÒNG HỌP', unifiSite: 'default', wlanConfId: 'room-wlan', campaignId: null, templateId: published.id, template: published, campaign: null, status: 'ACTIVE', startTime: new Date('2026-11-03T07:00:00Z'), endTime: new Date('2026-11-03T10:00:00Z'), targetApMacs: [roomAp, 'a4:f8:ff:32:c5:58'], createdAt: now, updatedAt: now };
const syntheticId = `meeting_${meeting.id}`;
const wlan = { _id: 'room-wlan', name: meeting.ssid, enabled: true, security: 'open', is_guest: false };
let meetings: typeof meeting[];
let campaigns: any[];
let enabled: boolean;
let managed: boolean;
beforeEach(() => {
  vi.clearAllMocks(); meetings = [{ ...meeting }]; campaigns = []; enabled = true; managed = true;
  mocks.db.attendanceSession.findMany.mockImplementation(async () => meetings);
  mocks.db.attendanceRegistration.findFirst.mockResolvedValue(null);
  mocks.db.campaign.findMany.mockImplementation(async () => campaigns);
  mocks.db.campaign.findFirst.mockImplementation(async () => campaigns[0] || null);
  mocks.db.campaign.findUnique.mockImplementation(async ({ where }: any) => campaigns.find(c => c.id === where.id) || null);
  mocks.db.template.findUnique.mockResolvedValue(published);
  mocks.db.template.findFirst.mockResolvedValue(null);
  mocks.db.systemSetting.findUnique.mockImplementation(async ({ where }: any) => where.key.startsWith('attendance:meeting:') ? { value: { version: 1, attendanceEnabled: enabled, manageRoomWifi: managed } } : null);
});

describe('managed meeting portal campaign', () => {
  it('makes an in-window published meeting eligible without creating a marketing campaign', async () => {
    const effective = await effectiveHotspotCampaigns(now);
    expect(effective.map(c => c.id)).toEqual([syntheticId]);
    expect(matchCampaign(wlan, [wlan], effective, 'default', now)?.id).toBe(syntheticId);
    expect(effective[0]).toMatchObject({ templateId: published.id, ssid: meeting.ssid, wlanConfId: 'room-wlan', endTime: meeting.endTime });
  });
  it('uses the identical signed campaign and published meeting template on a target AP', async () => {
    const runtime = await resolvePortalRuntime(mocks.db as any, context, now);
    expect(runtime.campaign?.id).toBe(syntheticId);
    expect(runtime.attendanceSession?.id).toBe(meeting.id);
    expect(readPortalSessionId(runtime.portalSessionId)).toMatchObject({ campaignId: syntheticId, attendanceSessionId: meeting.id, templateId: published.id, revisionId: 'meeting-revision', ssid: meeting.ssid });
    expect((await resolvePortalRuntime(mocks.db as any, context, now)).portalSessionId).toBe(runtime.portalSessionId);
  });
  // Policy 16/11 15:29: returning attendees keep admission after an absence warning.
  it('keeps admission for a registered attendee after the absence threshold is crossed', async () => {
    mocks.db.attendanceRegistration.findFirst.mockResolvedValue({ id: 'reg-1', status: 'ALERT_ABSENT' });

    const runtime = await resolvePortalRuntime(mocks.db as any, context, now);

    expect(runtime.attendanceSession?.id).toBe(meeting.id);
    expect(runtime.isAlreadyRegistered).toBe(true);
  });
  it('keeps the same meeting portal outside target APs without enrolling attendance', async () => {
    const runtime = await resolvePortalRuntime(mocks.db as any, { ...context, apMac: '11:22:33:44:55:66' }, now);
    expect(runtime.campaign?.id).toBe(syntheticId);
    expect(runtime.effectiveTemplateId).toBe(published.id);
    expect(runtime.attendanceSession).toBeNull();
    expect(runtime).toMatchObject({ attendanceScopeExcluded: true });
    expect(readPortalSessionId(runtime.portalSessionId)?.attendanceSessionId).toBe('');
  });
  it('invalidates its signed access when attendance is disabled, the meeting ends, or network identity changes', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(now);
      const token = (await resolvePortalRuntime(mocks.db as any, context, now)).portalSessionId;
      expect(await resolvePortalAccess(mocks.db as any, context, token)).not.toBeNull();
      expect(await resolvePortalAccess(mocks.db as any, { ...context, unifiSite: 'other' }, token)).toBeNull();
      expect(await resolvePortalAccess(mocks.db as any, { ...context, apMac: '11:22:33:44:55:66' }, token)).toBeNull();
      enabled = false;
      expect(await resolvePortalAccess(mocks.db as any, context, token)).toBeNull();
      enabled = true; vi.setSystemTime(meeting.endTime);
      expect(await resolvePortalAccess(mocks.db as any, context, token)).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('activates READY and pre-start meetings immediately upon creation while excluding draft, ended, disabled, unmanaged and unpublished meetings', async () => {
    meetings = [{ ...meeting, status: 'READY', startTime: new Date(now.getTime() + 30 * 60000) }];
    expect((await effectiveHotspotCampaigns(now)).map(c => c.id)).toEqual([syntheticId]);
    expect((await resolvePortalRuntime(mocks.db as any, context, now)).attendanceSession?.id).toBe(meeting.id);
    for (const patch of [{ status: 'DRAFT' }, { status: 'ENDED' }, { endTime: now }]) {
      meetings = [{ ...meeting, ...patch }]; expect(await effectiveHotspotCampaigns(now)).toEqual([]);
    }
    meetings = [{ ...meeting }]; enabled = false; expect(await effectiveHotspotCampaigns(now)).toEqual([]);
    enabled = true; managed = false; expect(await effectiveHotspotCampaigns(now)).toEqual([]);
    managed = true; meetings = [{ ...meeting, template: { ...published, publishedRevision: null } as any }]; mocks.db.template.findUnique.mockResolvedValue(null);
    expect(await effectiveHotspotCampaigns(now)).toEqual([]);
  });
  it('keeps attendance active for a READY meeting when room WiFi management is off', async () => {
    meetings = [{ ...meeting, status: 'READY' }];
    managed = false;
    const template = {
      ...published,
      publishedRevision: {
        ...published.publishedRevision,
        layoutJson: { elements: [{ type: 'attendance_gate', enabled: false }] },
      },
    };
    mocks.db.template.findUnique.mockResolvedValue(template as any);

    const runtime = await resolvePortalRuntime(mocks.db as any, context, now);

    expect(runtime.attendanceSession?.id).toBe(meeting.id);
    expect(runtime.layout).toMatchObject({ elements: [{ type: 'attendance_gate', enabled: true }] });
  });
  it('replaces only its explicitly linked campaign and fails closed on unrelated overlaps', async () => {
    const linked = { id: 'linked', name: 'Linked', ssid: meeting.ssid, unifiSite: 'default', wlanConfId: 'room-wlan', active: true, portalEnabled: true, startTime: meeting.startTime, endTime: new Date('2026-11-03T12:00:00Z'), template: published, redirectUrl: 'https://example.org/meeting', redirectPolicy:{version:1,mode:'rotation',targets:[{id:'one',url:'https://example.org/meeting'}]} };
    campaigns = [linked]; meetings = [{ ...meeting, campaignId: linked.id, campaign: linked } as any];
    const effective = await effectiveHotspotCampaigns(now);
    expect(effective.map(c => c.id)).toEqual([syntheticId]);
    expect(effective[0].redirectUrl).toBe(linked.redirectUrl);
    expect(effective[0].redirectPolicy).toEqual(linked.redirectPolicy);
    expect((await effectiveHotspotCampaigns(meeting.endTime)).map(c => c.id)).toEqual(['linked']);
    campaigns = [linked, { ...linked, id: 'unrelated' }];
    expect(matchCampaign(wlan, [wlan], await effectiveHotspotCampaigns(now), 'default', now)).toBeNull();
    const runtime = await resolvePortalRuntime(mocks.db as any, context, now);
    expect(runtime.campaign).toBeNull(); expect(runtime.attendanceAmbiguous).toBe(true);
  });
  it('preserves a linked campaign on a different known WLAN without treating it as an overlap', async () => {
    const linked = { id: 'other-wlan', name: 'Other WLAN', ssid: meeting.ssid, unifiSite: 'default', wlanConfId: 'different-wlan', active: true, portalEnabled: true, startTime: meeting.startTime, endTime: meeting.endTime, template: published, redirectUrl: 'https://example.org/other' };
    campaigns = [linked]; meetings = [{ ...meeting, campaignId: linked.id, campaign: linked } as any];
    const effective = await effectiveHotspotCampaigns(now);
    expect(effective.map(c => c.id)).toEqual(['other-wlan', syntheticId]);
    expect(matchCampaign(wlan, [wlan], effective, 'default', now)?.id).toBe(syntheticId);
    const runtime = await resolvePortalRuntime(mocks.db as any, { ...context, campaignId: syntheticId }, now);
    expect(runtime.campaign?.id).toBe(syntheticId);
    expect(runtime.attendanceAmbiguous).toBe(false);
  });
});
