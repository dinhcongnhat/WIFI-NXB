import {hasMeetingGuestAdmission} from './meeting-guests';
import {campaignResetEpoch} from '@/lib/network/campaign-reset-policy';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { signingSecret } from '@/lib/signing-secret';
import { PrismaClient, type Prisma } from '@prisma/client';
import { flowNode, GateScreenId, isTemplateDocumentV2, DeviceVariant, DEVICE_KEYS } from '@/lib/template-document';
import {readMeetingSettings} from './meeting-settings';
import {activateMeetingAttendanceLayout,createMeetingCampaign,hasConfiguredAttendanceTemplate,withMeetingCampaigns} from './meeting-campaign';
import {resolvePortalFallbackUrl} from '@/lib/redirect-url';
import { AttendanceSessionDto } from '@/types/attendance';
import { meetingAttendanceComplete } from './meeting-access-policy';

type RuntimeDb = Pick<PrismaClient, 'attendanceSession' | 'attendanceRegistration' | 'campaign' | 'template'> & Partial<Pick<PrismaClient,'systemSetting'>>;
/** `gateway` is the MikroTik Hotspot server that identified the device. Its VLAN is
 * the location proof, so meeting AP targets are satisfied without an AP MAC. */
export interface NetworkContext { ssid?: string; apMac?: string; mac?: string; sessionId?: string; campaignId?: string; templateId?: string; unifiSite?: string; device?: DeviceVariant; gateway?: string;
  /** False when neither a sealed gateway nor a UniFi site verified the network: no meeting is resolved or signed. */
  attendance?: boolean }
export function cleanMac(value: unknown): string { return typeof value === 'string' ? value.trim().toLowerCase().replace(/-/g, ':') : ''; }
export class PortalContextError extends Error {}
export function parseDevice(value: unknown): DeviceVariant {
  if (value === undefined || value === null || value === '') return 'mobile';
  if (!DEVICE_KEYS.includes(value as DeviceVariant)) throw new PortalContextError('Invalid portal device');
  return value as DeviceVariant;
}
export function hasPublishedGate(layout: unknown, screen: GateScreenId, device: DeviceVariant = 'mobile'): boolean {
  if (isTemplateDocumentV2(layout)) {
    // A gate enabled on any published variant is enforced whatever device the client claims.
    const enabled = (key: DeviceVariant) => {
      const variant = layout.variants[key];
      const node = variant ? flowNode(variant, screen) : null;
      return !!node && !node.hidden && node.element.type === screen && node.element.enabled !== false;
    };
    return enabled(device) || DEVICE_KEYS.some(enabled);
  }
  if (!layout || typeof layout !== 'object') return false;
  const value = layout as { elements?: Array<{type: string; enabled?: boolean; hidden?: boolean}>; children?: Array<{type: string; enabled?: boolean; hidden?: boolean; props?: {enabled?: boolean}}> };
  return !!(value.elements?.some(element => element.type === screen && !element.hidden && element.enabled !== false)
    || value.children?.some(element => element.type === screen && !element.hidden && element.enabled !== false && element.props?.enabled !== false));
}
export function isAttendanceTemplateReady(layout: unknown): boolean {
  return hasConfiguredAttendanceTemplate(layout);
}
export async function resolveAttendanceContext(db: RuntimeDb, context: NetworkContext, now = new Date()) {
  const ssid = context.ssid?.trim();
  if (!ssid) return { session: null, ambiguous: false };
  const where = { ssid, status: {in:['ACTIVE','READY']}, endTime: { gt: now }, ...(context.unifiSite ? { unifiSite: context.unifiSite } : {}) };
  const candidates = await db.attendanceSession.findMany({ where, orderBy: [{ startTime: 'desc' }, { id: 'asc' }] });
  const apMac = cleanMac(context.apMac);
  // Recheck context as defense against ambiguous IDs and reuse in route tests.
  const matches = candidates.filter(session => {
    const targets = Array.isArray(session.targetApMacs) ? session.targetApMacs.filter((item): item is string => typeof item === 'string').map(cleanMac) : [];
    return session.ssid.trim() === ssid && ['ACTIVE','READY'].includes(session.status) && Number.isFinite(new Date(session.startTime).getTime()) && new Date(session.endTime) > now
      && (!context.unifiSite || session.unifiSite === context.unifiSite)
      && (targets.length === 0 || !!context.gateway || (!!apMac && targets.includes(apMac)));
  });
  const enabled = (await Promise.all(matches.map(async session => ({session,settings:await readMeetingSettings(db,session.id)}))))
    .filter(item=>item.settings.attendanceEnabled)
    .map(item=>item.session);
  // Ambiguous overlapping sessions must never enroll a visitor arbitrarily.
  return { session: enabled.length === 1 && (!context.sessionId || enabled[0].id === context.sessionId) ? enabled[0] : null, ambiguous: enabled.length > 1 };
}
export async function resolveAttendanceSession(db: RuntimeDb, context: NetworkContext, now = new Date()) {
  return (await resolveAttendanceContext(db, context, now)).session;
}
/** Shared query for both controller ownership and signed portal resolution; AP scope belongs to attendance only. */
/** A managed meeting created without an explicit campaign still owns its room
 * SSID: when exactly one ordinary campaign targets the same SSID and site, treat
 * it as the linked campaign so the meeting shadows it instead of both matching
 * (ambiguous WLAN -> guest policy never adopted -> room WiFi never enabled). */
async function inferMeetingRoomCampaign(db:RuntimeDb,session:{ssid:string;unifiSite:string}){
  const candidates=await db.campaign.findMany({where:{ssid:session.ssid.trim()},include:{template:{include:{publishedRevision:true}}},take:10});
  const same=candidates.filter(c=>c.ssid.trim()===session.ssid.trim()&&(c.unifiSite||'default')===session.unifiSite);
  return same.length===1?same[0]:null;
}
export async function readEffectiveMeetingCampaigns(db: RuntimeDb, now = new Date(), context?: NetworkContext) {
  const ssid=context?.ssid?.trim();
  const sessions=await db.attendanceSession.findMany({
    where:{status:{in:['READY','ACTIVE']},endTime:{gt:now},...(ssid?{ssid}:{}),...(context?.unifiSite?{unifiSite:context.unifiSite}:{})},
    include:{template:{include:{publishedRevision:true}},campaign:{include:{template:{include:{publishedRevision:true}}}}},
  });
  const meetings=await Promise.all((sessions || []).map(async session=>{
    if(ssid && session.ssid.trim()!==ssid || context?.unifiSite && session.unifiSite!==context.unifiSite)return null;
    const settings=await readMeetingSettings(db,session.id);
    if(!settings.manageRoomWifi || !settings.attendanceEnabled)return null;
    const linked=session.campaign || (session.campaignId ? await db.campaign.findUnique({where:{id:session.campaignId},include:{template:{include:{publishedRevision:true}}}}):await inferMeetingRoomCampaign(db,session));
    let template=session.template || (session.templateId ? await db.template.findUnique({where:{id:session.templateId},include:{publishedRevision:true}}):null);
    if(!template?.publishedRevision)template=linked?.template || null;
    return createMeetingCampaign(session,settings,template,linked,now,resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL));
  }));
  return meetings.filter((meeting):meeting is NonNullable<typeof meeting>=>meeting!==null);
}
export async function resolvePortalRuntime(db: RuntimeDb, context: NetworkContext, now = new Date()) {
  const device = parseDevice(context.device);
  const attendanceAllowed = context.attendance !== false;
  const attendance = attendanceAllowed ? await resolveAttendanceContext(db, context, now) : { session: null, ambiguous: false };
  let attendanceSession = attendance.session;
  const include = { template: { include: { publishedRevision: true } } } as const;
  type OrdinaryCampaign=Prisma.CampaignGetPayload<{include:typeof include}>;
  type MeetingCampaign=Awaited<ReturnType<typeof readEffectiveMeetingCampaigns>>[number];
  let campaign:OrdinaryCampaign|MeetingCampaign|null = attendanceSession?.campaignId ? await db.campaign.findUnique({ where: { id: attendanceSession.campaignId }, include }) : null;
  let template = attendanceSession?.templateId ? await db.template.findUnique({ where: { id: attendanceSession.templateId }, include: { publishedRevision: true } }) : null;
  const meetingCampaigns=attendanceAllowed&&context.ssid?.trim()?await readEffectiveMeetingCampaigns(db,now,context):[];
  let meetingConflict=false;
  if(meetingCampaigns.length){
    const ssid=context.ssid!.trim();
    const selectedMeeting=meetingCampaigns.find(item=>item.id===context.campaignId) || (meetingCampaigns.length===1?meetingCampaigns[0]:null);
    const ordinary=await db.campaign.findMany({where:{active:true,ssid,startTime:{lte:now},endTime:{gt:now},template:{publishedRevisionId:{not:null}},...(context.unifiSite?{OR:[{unifiSite:context.unifiSite},{unifiSite:null}]}:{})},include});
    const effective=withMeetingCampaigns(ordinary.filter(item=>item.active && item.ssid.trim()===ssid && new Date(item.startTime)<=now && new Date(item.endTime)>now && !!item.template?.publishedRevision && (!context.unifiSite||(item.unifiSite||'default')===context.unifiSite)
      && (!selectedMeeting?.wlanConfId || !item.wlanConfId || item.wlanConfId===selectedMeeting.wlanConfId)),meetingCampaigns);
    campaign=effective.length===1 && (!context.campaignId||effective[0].id===context.campaignId)?effective[0]:null;
    meetingConflict=!campaign;
    if(meetingConflict)attendanceSession=null;
    template=campaign?.template || null;
  }
  if (!template?.publishedRevision) template = campaign?.template ?? null;
  if (!template?.publishedRevision && !meetingCampaigns.length) {
    const ssid = context.ssid?.trim();
    const valid = { active: true, startTime: { lte: now }, endTime: { gt: now }, template: { publishedRevisionId: { not: null } } };
    campaign = await db.campaign.findFirst({
      where: { ...valid, ...(ssid ? { ssid } : { portalEnabled: true }), ...(context.unifiSite ? { OR: [{ unifiSite: context.unifiSite }, { unifiSite: null }], ...(context.campaignId ? { id: context.campaignId } : {}) } : {}) },
      include, orderBy: [{ portalEnabled: 'desc' }, { startTime: 'desc' }, { id: 'asc' }],
    });
    template = campaign?.template ?? null;
  }
  // Unauthenticated portal visitors only ever see published revisions, never drafts.
  if (!template?.publishedRevision && context.templateId) {
    template = await db.template.findFirst({ where: { id: context.templateId, status: 'published', publishedRevisionId: { not: null } }, include: { publishedRevision: true } });
  }
  if (!template?.publishedRevision) {
    template = await db.template.findFirst({
      where: { status: 'published', publishedRevisionId: { not: null } },
      include: { publishedRevision: true },
      orderBy: { updatedAt: 'desc' },
    });
  }
  const revision = template?.publishedRevision ?? null;
  const publishedLayout = revision?.layoutJson ?? null;
  const meetingAttendance=!!attendanceSession && (!!campaign && 'meetingSessionId' in campaign || !isTemplateDocumentV2(publishedLayout));
  const invalidMeetingTemplate=!!attendanceSession && !!campaign && 'meetingSessionId' in campaign && !isAttendanceTemplateReady(publishedLayout);
  const layout=meetingAttendance && isAttendanceTemplateReady(publishedLayout)?activateMeetingAttendanceLayout(publishedLayout):publishedLayout;
  const registration = attendanceSession && cleanMac(context.mac) ? await db.attendanceRegistration.findFirst({ where: { sessionId: attendanceSession.id, primaryMac: cleanMac(context.mac) } }) : null;
  const strictMeetingAttendanceRequired=!!attendanceSession&&!!campaign&&'meetingSessionId' in campaign
    &&(await readMeetingSettings(db,attendanceSession.id)).manageRoomWifi;
  const isAlreadyRegistered = !!registration && !(strictMeetingAttendanceRequired&&!meetingAttendanceComplete(registration.status));
  const effectiveTemplateId = template?.id || null;
  const publishedRevisionId = revision ? revision.id : null;
  const resetEpoch=(context.unifiSite||context.gateway)&&campaign?.id?await campaignResetEpoch(db,campaign.id,cleanMac(context.mac),{gateway:!!context.gateway}):'';
  // Guest admission counts only under the Reset generation and revision it was given for.
  const isGuest=!isAlreadyRegistered&&!!attendanceSession&&await hasMeetingGuestAdmission(attendanceSession.id,cleanMac(context.mac),{resetEpoch:resetEpoch||'',revisionId:publishedRevisionId||''});
  const portalSessionId = makePortalSessionId({ ...(resetEpoch?{resetEpoch}:{}),...(context.gateway?{gateway:context.gateway}:{}),device, ssid: context.ssid?.trim() || '', apMac: cleanMac(context.apMac), mac: cleanMac(context.mac), unifiSite: context.unifiSite || '', attendanceSessionId: attendanceSession?.id || '', templateId: effectiveTemplateId || '', revisionId: publishedRevisionId || '', campaignId: campaign?.id || '' });
  const attendanceScopeExcluded=!!campaign && 'meetingSessionId' in campaign && !attendanceSession && !attendance.ambiguous && !meetingConflict;
  return { attendanceSession, attendanceAmbiguous: attendance.ambiguous || meetingConflict || invalidMeetingTemplate, attendanceScopeExcluded, strictMeetingAttendanceRequired, isGuest, device, campaign, template, layout, isAlreadyRegistered, effectiveTemplateId, publishedRevisionId, portalSessionId };
}
interface PortalContext { resetEpoch?:string;gateway?:string;device: DeviceVariant; ssid: string; apMac: string; mac: string; unifiSite: string; attendanceSessionId: string; templateId: string; revisionId: string; campaignId: string }
function signature(value: string): string { return createHmac('sha256', signingSecret()).update(value).digest('base64url'); }
function makePortalSessionId(context: PortalContext): string {
  const payload = Buffer.from(JSON.stringify(context)).toString('base64url');
  return `portal.${payload}.${signature(payload)}`;
}
export function readPortalSessionId(value: unknown): PortalContext | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  const [prefix, payload, supplied, extra] = value.split('.');
  if (prefix !== 'portal' || !payload || !supplied || extra) return null;
  try {
    const expected = signature(payload);
    if (expected.length !== supplied.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) return null;
    const context = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return ['ssid', 'apMac', 'mac', 'unifiSite', 'attendanceSessionId', 'templateId', 'revisionId', 'campaignId'].every(key => typeof context[key] === 'string') && DEVICE_KEYS.includes(context.device) && (context.resetEpoch===undefined||typeof context.resetEpoch==='string'&&/^[a-zA-Z\d_-]{1,100}$/.test(context.resetEpoch)) && (context.gateway===undefined||typeof context.gateway==='string'&&/^[\w.-]{1,64}$/.test(context.gateway)) ? context : null;
  } catch { return null; }
}
export async function resolvePortalAccess(db: RuntimeDb, context: NetworkContext, portalSessionId?: unknown) {
  if (!portalSessionId) return resolvePortalRuntime(db, context);
  const signed = readPortalSessionId(portalSessionId);
  if (!signed || (context.device && parseDevice(context.device) !== signed.device) || cleanMac(context.mac) !== signed.mac || (context.ssid && context.ssid.trim() !== signed.ssid) || (context.apMac && cleanMac(context.apMac) !== signed.apMac) || (context.unifiSite && context.unifiSite !== signed.unifiSite) || (context.gateway !== undefined && context.gateway !== (signed.gateway ?? ''))) return null;
  const runtime = await resolvePortalRuntime(db, { device: signed.device, ssid: signed.ssid, apMac: signed.apMac, mac: signed.mac, unifiSite: signed.unifiSite, sessionId: signed.attendanceSessionId, campaignId: signed.campaignId, ...(signed.gateway?{gateway:signed.gateway}:{}) });
  return runtime.portalSessionId === portalSessionId ? runtime : null;
}
export function requiresSignedPortalSession(runtime: Awaited<ReturnType<typeof resolvePortalRuntime>>): boolean {
  return !!runtime.attendanceSession || runtime.attendanceAmbiguous || hasPublishedGate(runtime.layout, 'video_gate', runtime.device) || hasPublishedGate(runtime.layout, 'attendance_gate', runtime.device) || hasPublishedGate(runtime.layout, 'announcement', runtime.device);
}
export function attendanceSessionDto(session: NonNullable<Awaited<ReturnType<typeof resolveAttendanceSession>>>): AttendanceSessionDto {
  return { ...session, formSchema: session.formSchema as unknown as AttendanceSessionDto['formSchema'], targetApMacs: session.targetApMacs as string[], status: session.status as AttendanceSessionDto['status'], dialogTitle: session.dialogTitle || 'Điểm danh cuộc họp', confirmButtonText: session.confirmButtonText || 'Xác nhận điểm danh và kết nối', successMessage: session.successMessage || 'Điểm danh thành công!', startTime: session.startTime.toISOString(), endTime: session.endTime.toISOString(), endedAt: session.endedAt?.toISOString() ?? null, createdAt: session.createdAt.toISOString(), updatedAt: session.updatedAt.toISOString() };
}
