import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/attendance/meeting-guests', () => ({ hasMeetingGuestAdmission: async () => false }));
import { createPresetDocument, TEMPLATE_PRESETS } from '@/lib/template-presets';
import { clone, DEVICE_KEYS, flowNode } from '@/lib/template-document';
import { hasPublishedGate, isAttendanceTemplateReady, resolvePortalRuntime } from '@/lib/attendance/runtime';
const now = new Date('2026-11-03T08:00:00Z');
const apMac = 'a4:f8:ff:32:b4:b7';
const context = { ssid: 'WIFI PHÒNG HỌP', unifiSite: 'default', apMac, mac: 'aa:bb:cc:dd:ee:ff' };
function fixture(preset: string) {
  const layout = createPresetDocument(preset);
  const template = { id: 'published-template', publishedRevisionId: 'unchanged-revision', publishedRevision: { id: 'unchanged-revision', layoutJson: layout } };
  const meeting = { id: 'meeting', name: 'Meeting', ssid: context.ssid, unifiSite: 'default', wlanConfId: 'room-wlan', campaignId: null, templateId: template.id, template, campaign: null, status: 'ACTIVE', startTime: new Date('2026-11-03T07:00:00Z'), endTime: new Date('2026-11-03T10:00:00Z'), targetApMacs: [apMac, 'a4:f8:ff:32:c5:58'], createdAt: now, updatedAt: now };
  const settings = { version: 1, attendanceEnabled: true, manageRoomWifi: true };
  const db = {
    attendanceSession: { findMany: vi.fn(async () => [meeting]) }, attendanceRegistration: { findFirst: vi.fn(async () => null) },
    campaign: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null), findUnique: vi.fn(async () => null) },
    template: { findUnique: vi.fn(async () => template), findFirst: vi.fn(async () => template) },
    systemSetting: { findUnique: vi.fn(async ({ where }: any) => where.key.startsWith('attendance:meeting:') ? { value: settings } : null) },
  };
  return { layout, template, meeting, settings, db };
}

describe('published template attendance capability', () => {
  for (const preset of TEMPLATE_PRESETS) {
    it(`${preset.id} can run meeting attendance without republishing its daily gate settings`, async () => {
      const { layout, db } = fixture(preset.id);
      const publishedBefore = clone(layout);
      expect(isAttendanceTemplateReady(layout)).toBe(true);
      const runtime = await resolvePortalRuntime(db as any, context, now);
      expect(runtime.attendanceSession?.id).toBe('meeting');
      expect(runtime.publishedRevisionId).toBe('unchanged-revision');
      for (const device of DEVICE_KEYS) expect(hasPublishedGate(runtime.layout, 'attendance_gate', device)).toBe(true);
      expect(layout).toEqual(publishedBefore);
      expect(runtime.layout).not.toBe(layout);
    });
  }
  it('does not activate attendance for disabled meetings, missing/outside APs, another SSID, or legacy unmanaged meetings', async () => {
    const { layout, settings, db } = fixture('trien-lam');
    const before = clone(layout);
    for (const changed of [{ apMac: '' }, { apMac: '11:22:33:44:55:66' }, { ssid: 'NXBCTQGST' }]) {
      const runtime = await resolvePortalRuntime(db as any, { ...context, ...changed }, now);
      expect(runtime.attendanceSession).toBeNull();
      expect(runtime.layout).toEqual(before);
      expect(hasPublishedGate(runtime.layout, 'attendance_gate')).toBe(false);
    }
    settings.attendanceEnabled = false;
    expect((await resolvePortalRuntime(db as any, context, now)).layout).toEqual(before);
    settings.attendanceEnabled = true; settings.manageRoomWifi = false;
    expect((await resolvePortalRuntime(db as any, context, now)).layout).toEqual(before);
    expect(layout).toEqual(before);
  });
  it('rejects hidden, deleted or disabled functional attendance content and hidden controllers', () => {
    for (const remove of [
      (doc: ReturnType<typeof createPresetDocument>) => { doc.variants.tablet.screens!.attendance_gate!.sections = []; },
      (doc: ReturnType<typeof createPresetDocument>) => { delete doc.variants.tablet.screens!.attendance_gate; },
      (doc: ReturnType<typeof createPresetDocument>) => { doc.variants.tablet.screens!.attendance_gate!.sections[0].hidden = true; },
      (doc: ReturnType<typeof createPresetDocument>) => { doc.variants.tablet.screens!.attendance_gate!.sections.flatMap(section => section.nodes).filter(node => node.element.type === 'flow_content').forEach(node => { node.hidden = true; }); },
      (doc: ReturnType<typeof createPresetDocument>) => { flowNode(doc.variants.tablet, 'attendance_gate')!.hidden = true; },
    ]) {
      const doc = createPresetDocument('hoi-nghi'); remove(doc);
      expect(isAttendanceTemplateReady(doc)).toBe(false);
    }
  });
});
