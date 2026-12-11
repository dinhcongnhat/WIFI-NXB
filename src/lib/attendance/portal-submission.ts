import { cleanMac, parseDevice, readPortalSessionId } from './runtime';
import { isValidAttendancePhone } from './identity';
import type { FormFieldDefinition } from '@/types/attendance';

export class AttendanceSubmissionError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

/** Stream limit applies even when Content-Length is absent or dishonest. */
export async function readAttendanceBody(request: Request): Promise<Record<string, unknown>> {
  const limit = 16 * 1024;
  const length = request.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > limit) throw new AttendanceSubmissionError(413, 'Biểu mẫu quá lớn. Vui lòng rút ngắn nội dung.');
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          throw new AttendanceSubmissionError(413, 'Biểu mẫu quá lớn. Vui lòng rút ngắn nội dung.');
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch { throw new AttendanceSubmissionError(400, 'Biểu mẫu không hợp lệ. Vui lòng thử lại.'); }
}

export function signedAttendanceContext(body: Record<string, unknown>) {
  const signed = readPortalSessionId(body.portalSessionId);
  const mac = cleanMac(body.mac);
  // Attendance needs a verified network: a sealed MikroTik gateway or a UniFi site (F-c1aba02a01).
  if (!signed || !signed.attendanceSessionId || (!signed.gateway && !signed.unifiSite) || !/^([a-f0-9]{2}:){5}[a-f0-9]{2}$/.test(mac) || mac === '00:00:00:00:00:00' || (parseInt(mac.slice(0, 2), 16) & 1) || signed.mac !== mac) throw new AttendanceSubmissionError(400, 'Phiên kết nối không hợp lệ. Vui lòng mở lại trang WiFi.');
  const assertions = [
    ['ssid', signed.ssid], ['sessionId', signed.attendanceSessionId], ['apMac', signed.apMac], ['unifiSite', signed.unifiSite],
  ] as const;
  for (const [key, expected] of assertions) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'string' || (key === 'apMac' ? cleanMac(body[key]) : (body[key] as string).trim()) !== expected) throw new AttendanceSubmissionError(400, 'Thông tin mạng WiFi đã thay đổi. Vui lòng mở lại trang đăng nhập.');
  }
  if (body.device !== undefined && parseDevice(body.device) !== signed.device) throw new AttendanceSubmissionError(400, 'Invalid portal device');
  return { sessionId: signed.attendanceSessionId, ssid: signed.ssid, apMac: signed.apMac, unifiSite: signed.unifiSite, mac: signed.mac, device: signed.device, ...(signed.gateway ? { gateway: signed.gateway } : {}) };
}

/** Validate only the active session's configured fields; never persist unknown keys. */
export function validateAttendanceAnswers(input: unknown, fields: FormFieldDefinition[], nameKey: string, identityKey: string): Record<string, string | boolean | string[]> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AttendanceSubmissionError(422, 'Biểu mẫu không hợp lệ.');
  const supplied = input as Record<string, unknown>;
  const allowed = new Set(fields.map(field => field.id));
  if (Object.keys(supplied).length > fields.length || Object.keys(supplied).some(key => !allowed.has(key) || ['__proto__', 'constructor', 'prototype'].includes(key))) throw new AttendanceSubmissionError(422, 'Biểu mẫu có trường không hợp lệ. Vui lòng tải lại trang.');
  const answers: Record<string, string | boolean | string[]> = {};
  const fieldErrors: Record<string, string> = {};
  for (const field of fields) {
    const value = supplied[field.id];
    const empty = value === undefined || value === null || value === '' || typeof value === 'string' && !value.trim() || Array.isArray(value) && !value.length || field.type === 'checkbox' && value === false;
    if (empty) {
      if (field.required) fieldErrors[field.id] = `Vui lòng nhập ${field.label}`;
      // Optional controls can submit an empty string before their first interaction.
      else if (value === '' || value === false) answers[field.id] = value;
      continue;
    }
    const max = Math.min(field.type === 'textarea' ? 4096 : 2048, Number.isInteger(field.maxLength) && field.maxLength! > 0 ? field.maxLength! : 4096, field.id === nameKey || field.id === identityKey ? 256 : field.type === 'phone' ? 24 : 4096);
    let valid = false;
    if (field.type === 'checkbox') {
      valid = field.options?.length
        ? Array.isArray(value) && value.length <= field.options.length && new Set(value).size === value.length && value.every(item => typeof item === 'string' && field.options!.includes(item) && item.length <= max)
        : typeof value === 'boolean';
    } else if (typeof value === 'string' && value.length <= max) {
      valid = true;
      if (field.type === 'select' || field.type === 'radio') valid = !!field.options?.includes(value);
      else if (field.type === 'number') valid = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value));
      else if (field.type === 'email') valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      else if (field.type === 'phone') valid = isValidAttendancePhone(value);
      else if (field.type === 'date') valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
      else if (!['text', 'textarea'].includes(field.type)) valid = false;
    }
    if (!valid) fieldErrors[field.id] = `Thông tin ${field.label} không hợp lệ hoặc quá dài.`;
    else answers[field.id] = value as string | boolean | string[];
  }
  if (Object.keys(fieldErrors).length) throw new AttendanceSubmissionError(422, 'Vui lòng kiểm tra thông tin biểu mẫu.', { fieldErrors });
  return answers;
}
