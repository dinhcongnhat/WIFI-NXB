import type { MeetingSettings } from './meeting-settings';
import { normalizeRedirectUrl } from '@/lib/redirect-url';
import { clone, DEVICE_KEYS, flowNode, isTemplateDocumentV2, visibleNodes } from '@/lib/template-document';

/** Daily gate visibility is independent from whether a published attendance form is usable. */
export function hasConfiguredAttendanceTemplate(layout: unknown): boolean {
  if (isTemplateDocumentV2(layout)) return DEVICE_KEYS.every(device => {
    const variant = layout.variants[device];
    const controller = variant && flowNode(variant, 'attendance_gate');
    const surface = variant?.screens?.attendance_gate;
    return !!controller && !controller.hidden && controller.element.type === 'attendance_gate'
      && !!surface?.sections.some(section => !section.hidden && visibleNodes(section.nodes).some(node => node.element.type === 'flow_content' && node.element.screen === 'attendance_gate'));
  });
  if (!layout || typeof layout !== 'object') return false;
  const value = layout as { elements?: Array<{ type: string; hidden?: boolean }>; children?: Array<{ type: string; hidden?: boolean }> };
  return !!(value.elements?.some(element => element.type === 'attendance_gate' && !element.hidden)
    || value.children?.some(element => element.type === 'attendance_gate' && !element.hidden));
}
/** Activate only a response copy; the published revision keeps its day-to-day gate settings. */
export function activateMeetingAttendanceLayout<T>(layout: T): T {
  const active = clone(layout);
  if (isTemplateDocumentV2(active)) {
    for (const device of DEVICE_KEYS) {
      const controller = flowNode(active.variants[device], 'attendance_gate');
      if (controller?.element.type === 'attendance_gate') controller.element.enabled = true;
    }
  } else if (active && typeof active === 'object') {
    const value = active as { elements?: Array<{ type: string; enabled?: boolean }>; children?: Array<{ type: string; enabled?: boolean; props?: { enabled?: boolean } }> };
    value.elements?.filter(element => element.type === 'attendance_gate').forEach(element => { element.enabled = true; });
    value.children?.filter(element => element.type === 'attendance_gate').forEach(element => { element.enabled = true; if (element.props) element.props.enabled = true; });
  }
  return active;
}

export interface MeetingCampaignSource {
  id: string; name: string; ssid: string; unifiSite: string; wlanConfId?: string | null;
  campaignId?: string | null; status: string; startTime: Date | string; endTime: Date | string;
  createdAt?: Date | string; updatedAt?: Date | string;
}
interface CampaignTarget {
  id: string; ssid: string; unifiSite?: string | null; wlanConfId?: string | null;
}
type LinkedCampaign = CampaignTarget & { redirectUrl?: string | null;redirectPolicy?:unknown };
export function isMeetingCampaignId(value: unknown): boolean {
  return typeof value === 'string' && /^meeting_[a-zA-Z\d_-]{1,92}$/.test(value);
}
/** A virtual campaign shares the existing timed guest lifecycle without a campaign database row. */
export function createMeetingCampaign<T extends { id: string; publishedRevision?: unknown }>(
  meeting: MeetingCampaignSource, settings: MeetingSettings, template: T | null | undefined,
  linked: LinkedCampaign | null | undefined, now: Date, fallbackRedirect: string,
) {
  const id = `meeting_${meeting.id}`;
  const startMs = new Date(meeting.startTime).getTime();
  if (!isMeetingCampaignId(id) || !settings.manageRoomWifi || !settings.attendanceEnabled
    || !['READY', 'ACTIVE'].includes(meeting.status) || !Number.isFinite(startMs)
    || !(new Date(meeting.endTime) > now) || !meeting.ssid.trim()
    || !/^[a-zA-Z\d_-]{1,100}$/.test(meeting.unifiSite) || !template?.publishedRevision) return null;
  const sameNetwork = linked?.ssid.trim() === meeting.ssid.trim() && (linked.unifiSite || 'default') === meeting.unifiSite;
  return {
    id, name: meeting.name, ssid: meeting.ssid.trim(), unifiSite: meeting.unifiSite,
    wlanConfId: meeting.wlanConfId || (sameNetwork ? linked?.wlanConfId : null) || null,
    templateId: template.id, template, active: true, portalEnabled: true,
    startTime: new Date(Math.min(startMs, now.getTime())), endTime: new Date(meeting.endTime),
    createdAt: new Date(meeting.createdAt || meeting.startTime), updatedAt: new Date(meeting.updatedAt || meeting.startTime),
    redirectUrl: normalizeRedirectUrl(linked?.redirectUrl) || fallbackRedirect,
    redirectPolicy: linked?.redirectPolicy ?? null,
    meetingSessionId: meeting.id, sourceCampaignId: meeting.campaignId || (sameNetwork ? linked?.id ?? null : null),
  };
}
/** Only the explicit linked network is shadowed; unrelated overlaps stay ambiguous. */
export function withMeetingCampaigns<C extends CampaignTarget, M extends CampaignTarget & { sourceCampaignId: string | null }>(campaigns: C[], meetings: M[]): Array<C | M> {
  return [...campaigns.filter(campaign => !meetings.some(meeting => meeting.sourceCampaignId === campaign.id
    && meeting.ssid.trim() === campaign.ssid.trim() && meeting.unifiSite === (campaign.unifiSite || 'default')
    && (!meeting.wlanConfId || !campaign.wlanConfId || meeting.wlanConfId === campaign.wlanConfId))), ...meetings];
}
