import {validateStudioPresentation} from './puck/studio-types';
import { Prisma, PrismaClient } from '@prisma/client';
import {validateConnectCountdown} from './connect-countdown';
import { COMPONENT_LABELS, DEVICES, DEVICE_KEYS, SCREEN_LABELS, isTemplateDocumentV2, validMediaRef, validateDocument, validateGateElementConfig } from '@/lib/template-document';
import { normalizeLegacyMediaUrl } from '@/lib/minio';
import { isTemplateConfig, normalizeTemplateConfigMedia } from '@/types';

export class PublishingError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}
export function expectedVersion(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new PublishingError(400, 'expectedVersion must be a positive integer');
  return value as number;
}
// Bounded walk (F-c388efc1df): a hostile deeply nested layout must not overflow the stack on every read.
const MAX_LAYOUT_DEPTH = 200, MAX_LAYOUT_ENTRIES = 100_000;
class LayoutTooLarge extends Error {}

// Content security validation for template drafts (F-05):
// Reject raw HTML tags, active script/iframe sinks, event handlers, and external/internal CSS url() injection.
const FORBIDDEN_TEMPLATE_KEYS = new Set([
  'rawhtml', 'html', 'innerhtml', 'dangerouslysetinnerhtml', 'richtext', 'customcss', 'script', '__proto__', 'constructor', 'prototype',
]);
const HTML_TAG_INJECTION = /<\s*\/?\s*(?:script|iframe|object|embed|svg|style|link|meta|form|img|body|html|base|applet|frame|frameset|math|template|textarea|title)\b/i;
const ACTIVE_SCHEME_OR_HANDLER = /(?:(?:javascript|vbscript)\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml|application\/)|\bon[a-z]{2,20}\s*=)/i;
const DANGEROUS_CSS_PATTERN = /(?:@import\b|expression\s*\(|url\s*\(\s*['"]?\s*(?:https?:|\/\/|data:|javascript:|file:))/i;
const SAFE_CSS_GRADIENT = /^(?:(?:repeating-)?(?:linear|radial|conic)-gradient\s*\([^{};<>]+\)(?:\s*,\s*)?)+$/i;

function assertSafeTemplateContent(value: unknown, parentKey = '', depth = 0): void {
  if (depth > MAX_LAYOUT_DEPTH) throw new PublishingError(400, 'layoutJson is too deeply nested or too large');
  if (typeof value === 'string') {
    if (HTML_TAG_INJECTION.test(value) || ACTIVE_SCHEME_OR_HANDLER.test(value) || DANGEROUS_CSS_PATTERN.test(value)) {
      throw new PublishingError(400, 'Nội dung template chứa mã HTML, iframe hoặc CSS không được phép.');
    }
    if (parentKey === 'backgroundImage' && value.trim()) {
      const trimmed = value.trim();
      if (!trimmed.startsWith('/api/media/') && !trimmed.startsWith('/nxb-templates/') && !trimmed.startsWith('/')) {
        throw new PublishingError(400, 'Đường dẫn ảnh nền phải là tài nguyên nội bộ hợp lệ.');
      }
      if (trimmed.startsWith('//')) {
        throw new PublishingError(400, 'Đường dẫn ảnh nền không được trỏ tới nguồn bên ngoài.');
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertSafeTemplateContent(item, parentKey, depth + 1);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, entry] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (FORBIDDEN_TEMPLATE_KEYS.has(lower)) {
        throw new PublishingError(400, `Trường '${k}' không được phép trong template.`);
      }
      if (lower === 'css') {
        if (parentKey !== 'gradient' || typeof entry !== 'string' || !SAFE_CSS_GRADIENT.test(entry.trim()) || /url\s*\(/i.test(entry)) {
          throw new PublishingError(400, 'Trường CSS tùy chỉnh không được phép trong template.');
        }
        continue;
      }
      assertSafeTemplateContent(entry, k, depth + 1);
    }
  }
}
function normalizeMediaBounded(value: unknown, state: { entries: number }, depth: number): unknown {
  if (++state.entries > MAX_LAYOUT_ENTRIES || depth > MAX_LAYOUT_DEPTH) throw new LayoutTooLarge();
  if (typeof value === 'string') return normalizeLegacyMediaUrl(value);
  if (Array.isArray(value)) return value.map(entry => normalizeMediaBounded(entry, state, depth + 1));
  if (value && typeof value === 'object') {
    const normalized = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, normalizeMediaBounded(entry, state, depth + 1)]));
    if (normalized.kind === 'external' && typeof normalized.url === 'string' && normalized.url.startsWith('/api/media/')) {
      return { kind: 'object', key: normalized.url.slice(11).split('/').map(decodeURIComponent).join('/') };
    }
    return normalized;
  }
  return value;
}
/** Writes: reject an oversized or over-nested layout before it is stored. */
export function assertLayoutBounds(value: unknown): void {
  try { normalizeMediaBounded(value, { entries: 0 }, 0); }
  catch (error) { if (error instanceof LayoutTooLarge) throw new PublishingError(400, 'layoutJson is too deeply nested or too large'); throw error; }
}
/** Reads never fail on a legacy oversized row: it is returned as stored, unnormalized. */
export function normalizeStoredMedia(value: unknown): unknown {
  try { return normalizeMediaBounded(value, { entries: 0 }, 0); }
  catch (error) { if (error instanceof LayoutTooLarge) return value; throw error; }
}
// Normalize response copies only: immutable snapshots remain byte-for-byte in DB.
export function templateForRead<T extends { layoutJson: unknown; publishedRevision?: { layoutJson: unknown } | null }>(template: T): T {
  return { ...template, layoutJson: normalizeStoredMedia(template.layoutJson), ...(template.publishedRevision ? { publishedRevision: { ...template.publishedRevision, layoutJson: normalizeStoredMedia(template.publishedRevision.layoutJson) } } : {}) } as T;
}
// Drafts may be incomplete, but malformed structures must never enter the editor.
function validateDraftStructure(value: Record<string, unknown>) {
  if (value.schemaVersion === undefined) return;
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const fail = () => { throw new PublishingError(400, 'Malformed V2 document structure'); };
  if (value.schemaVersion !== 2 || !object(value.variants) || !Array.isArray(value.brandColors)) fail();
  let count = 0;
  const media = (v: unknown) => { if (!object(v) || !Object.values(v).every(ref => validMediaRef(ref as Parameters<typeof validMediaRef>[0]))) fail(); };
  const walk = (v: unknown, ids: Set<string>, device: keyof typeof DEVICES, depth = 0): void => {
    if (!object(v) || ++count > 2000 || depth > 10) return fail();
    if (typeof v.id !== 'string' || ids.has(v.id) || !object(v.element) || typeof v.element.type !== 'string' || !Object.hasOwn(COMPONENT_LABELS, v.element.type) || !object(v.layout)) return fail();
    if (v.element.type === 'flow_content' && !['video_gate', 'attendance_gate', 'announcement'].includes(v.element.screen as string)) return fail();
    if(v.element.type==='connect_button'){
      const errors=validateConnectCountdown(v.element);
      if(errors.length)throw new PublishingError(400,errors[0],errors.map(message=>({severity:'error',message,variant:device,nodeId:v.id})));
    }
    if (v.element.type === 'video_gate' || v.element.type === 'attendance_gate') {
      const gateErrors = validateGateElementConfig(v.element, SCREEN_LABELS[v.element.type], DEVICES[device].label);
      if (gateErrors.length > 0) throw new PublishingError(400, gateErrors[0], gateErrors.map(message => ({ severity: 'error', message, variant: device, nodeId: v.id })));
    }
    const presentationErrors=validateStudioPresentation(v.studio);
    if(presentationErrors.length)throw new PublishingError(400,presentationErrors[0]);
    ids.add(v.id);
    for (const key of ['x', 'y', 'width', 'height', 'rotation']) if (typeof v.layout[key] !== 'number' || !Number.isFinite(v.layout[key])) fail();
    if ((v.layout.width as number) <= 0 || (v.layout.height as number) <= 0) fail();
    media(v.media);
    if (v.children !== undefined) { if (!Array.isArray(v.children)) return fail(); v.children.forEach(child => walk(child, ids, device, depth + 1)); }
  };
  for (const device of DEVICE_KEYS) {
    const variant = (value.variants as Record<string, unknown>)[device];
    if (!object(variant) || !object(variant.viewport) || !object(variant.background) || !object(variant.flow) || !Array.isArray(variant.sections)) return fail();
    if (![variant.viewport.width, variant.viewport.height].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 240 && n <= 4096)) fail();
    media(variant.backgroundMedia);
    const ids = new Set<string>();
    for (const section of variant.sections) {
      if (!object(section) || !['flow', 'freeform'].includes(section.mode as string) || !Array.isArray(section.nodes) || ![section.width, section.height].every(n => typeof n === 'number' && Number.isFinite(n) && n > 0)) return fail();
      section.nodes.forEach(node => walk(node, ids, device));
    }
    for (const node of Object.values(variant.flow)) if (node !== undefined && node !== null) walk(node, ids, device);
    if (variant.screens !== undefined) {
      if (!object(variant.screens)) return fail();
      for (const [screen, surface] of Object.entries(variant.screens)) {
        if (!['video_gate', 'attendance_gate', 'announcement'].includes(screen) || !object(surface) || !object(surface.background) || !Array.isArray(surface.sections)) return fail();
        media(surface.backgroundMedia);
        for (const section of surface.sections) {
          if (!object(section) || !['flow', 'freeform'].includes(section.mode as string) || !Array.isArray(section.nodes) || ![section.width, section.height].every(n => typeof n === 'number' && Number.isFinite(n) && n > 0)) return fail();
          section.nodes.forEach(node => walk(node, ids, device));
        }
      }
    }
  }
}
export function normalizeDraft(value: unknown): Prisma.InputJsonValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PublishingError(400, 'layoutJson must be a document object');
  assertLayoutBounds(value);
  const recognized = isTemplateDocumentV2(value) || isTemplateConfig(value) || ('type' in value && (value as Record<string, unknown>).type === 'page' && 'children' in value && Array.isArray((value as Record<string, unknown>).children));
  if (!recognized) throw new PublishingError(400, 'Định dạng layoutJson không được hỗ trợ.');
  assertSafeTemplateContent(value);
  if (isTemplateDocumentV2(value)) value = normalizeStoredMedia(value);
  validateDraftStructure(value as Record<string, unknown>);
  // Preserve recognized legacy formats; reject arbitrary untyped payloads (F-05).
  return (isTemplateConfig(value) ? normalizeTemplateConfigMedia(value) : value) as Prisma.InputJsonValue;
}
export function validatePublish(value: unknown) {
  if (isTemplateDocumentV2(value)) {
    validateDraftStructure(value as unknown as Record<string, unknown>);
    const issues = validateDocument(value);
    if (issues.some(issue => issue.severity === 'error')) throw new PublishingError(422, 'Draft is not ready to publish', issues);
    return issues;
  }
  // Legacy snapshots are preserved for compatibility; reject unrecognized drafts.
  if (!isTemplateConfig(value) && !(value && typeof value === 'object' && 'type' in value && value.type === 'page' && 'children' in value && Array.isArray(value.children))) {
    throw new PublishingError(422, 'Unsupported legacy document; migrate it before publishing');
  }
  return [];
}
export async function saveDraft(db: PrismaClient, id: string, version: number | undefined, data: Prisma.TemplateUpdateManyMutationInput) {
  if (data.status !== undefined && (typeof data.status !== 'string' || data.status === 'published')) throw new PublishingError(400, 'Use the publish endpoint to publish a validated revision');
  return db.$transaction(async tx => {
    const current = await tx.template.findUnique({ where: { id } });
    if (!current) throw new PublishingError(404, 'Template not found');
    if (version === undefined && data.layoutJson !== undefined) throw new PublishingError(400, 'expectedVersion is required when changing layoutJson');
    const changed = await tx.template.updateMany({ where: { id, draftVersion: version ?? current.draftVersion }, data: { ...data, draftVersion: { increment: 1 } } });
    if (!changed.count) throw new PublishingError(409, 'Draft changed; reload before saving');
    return tx.template.findUniqueOrThrow({ where: { id }, include: { campaigns: true, publishedRevision: true } });
  });
}
export async function publishDraft(db: PrismaClient, id: string, version: number, author: string) {
  return db.$transaction(async tx => {
    const current = await tx.template.findUnique({ where: { id } });
    if (!current) throw new PublishingError(404, 'Template not found');
    if (current.draftVersion !== version) throw new PublishingError(409, 'Draft changed; reload before publishing');
    const warnings = validatePublish(current.layoutJson);
    // Claim this exact draft before snapshot creation; concurrent writers wait and
    // re-evaluate the version predicate, so a stale publish cannot win.
    const claimed = await tx.template.updateMany({ where: { id, draftVersion: version }, data: { draftVersion: { increment: 1 } } });
    if (!claimed.count) throw new PublishingError(409, 'Draft changed; reload before publishing');
    const revision = await tx.templateRevision.create({ data: { templateId: id, layoutJson: current.layoutJson as Prisma.InputJsonValue, author } });
    const template = await tx.template.update({ where: { id }, data: { publishedRevisionId: revision.id, status: 'published' }, include: { publishedRevision: true, campaigns: true } });
    return { ...template, warnings };
  });
}
export async function restoreRevision(db: PrismaClient, id: string, revisionId: string, version: number) {
  const revision = await db.templateRevision.findFirst({ where: { id: revisionId, templateId: id } });
  if (!revision) throw new PublishingError(404, 'Revision not found');
  return saveDraft(db, id, version, { layoutJson: revision.layoutJson as Prisma.InputJsonValue, status: 'draft' });
}
