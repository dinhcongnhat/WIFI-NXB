import type { FormFieldDefinition } from '@/types/attendance';

export const DUPLICATE_ATTENDEE_PHONE_FIELD_ID = '__duplicate_attendee_phone';
export const DUPLICATE_ATTENDEE_PHONE_FIELD: FormFieldDefinition = {
  id: DUPLICATE_ATTENDEE_PHONE_FIELD_ID,
  type: 'phone',
  label: 'Số điện thoại để phân biệt',
  placeholder: 'Nhập số điện thoại liên hệ',
  required: true,
  maxLength: 24,
};

export function normalizeAttendanceIdentity(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizedFieldTokens(field: FormFieldDefinition): string {
  return normalizeAttendanceIdentity(`${field.id} ${field.label}`);
}

export function findDepartmentField(fields: FormFieldDefinition[]): FormFieldDefinition | undefined {
  const candidates = fields
    .map(field => ({ field, tokens: normalizedFieldTokens(field) }))
    .filter(({ tokens }) => /\b(department|division|work unit|organization|agency|office|don vi|co quan|phong ban|bo phan)\b/.test(tokens));
  return candidates[0]?.field;
}

export function findPhoneField(fields: FormFieldDefinition[]): FormFieldDefinition | undefined {
  return fields.find(field => field.type === 'phone') || fields.find(field => {
    const tokens = normalizedFieldTokens(field);
    return /\b(phone|mobile|telephone|sdt|so dien thoai|dien thoai|phone number)\b/.test(tokens);
  });
}

export function requireDuplicateAttendeePhoneField(fields: FormFieldDefinition[]): FormFieldDefinition[] {
  const phoneField = findPhoneField(fields);
  if (phoneField) return fields.map(field => field.id === phoneField.id ? { ...field, required: true } : field);
  return [...fields, { ...DUPLICATE_ATTENDEE_PHONE_FIELD }];
}

export function normalizeAttendancePhone(value: unknown): string {
  if (typeof value !== 'string') return '';
  const digits = value.replace(/\D/g, '');
  // Treat Vietnamese international and domestic spellings as the same number.
  return digits.startsWith('84') && digits.length === 11 ? `0${digits.slice(2)}` : digits;
}

export function isValidAttendancePhone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 24 || !/^\+?[0-9][0-9\s().-]*$/.test(value.trim())) return false;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

export function readAttendancePhone(
  fields: FormFieldDefinition[],
  answers: Record<string, unknown>,
): { value: string; normalized: string } | null {
  const field = findPhoneField(fields);
  const raw = (field ? answers[field.id] : undefined) ?? answers[DUPLICATE_ATTENDEE_PHONE_FIELD_ID];
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return { value: raw.trim(), normalized: normalizeAttendancePhone(raw) };
}

export type AttendanceIdentityRegistration = {
  primaryMac: string;
  displayName: string;
  identityValue?: string;
  formAnswers?: unknown;
};

function asAnswers(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function attendeeDepartment(fields: FormFieldDefinition[], answers: Record<string, unknown>): string {
  const field = findDepartmentField(fields);
  return field && typeof answers[field.id] === 'string' ? normalizeAttendanceIdentity(answers[field.id]) : '';
}

export function sameAttendanceNameAndDepartment({
  fields,
  nameFieldKey,
  displayName,
  answers,
  registration,
}: {
  fields: FormFieldDefinition[];
  nameFieldKey: string;
  displayName: string;
  answers: Record<string, unknown>;
  registration: AttendanceIdentityRegistration;
}): boolean {
  const previousAnswers = asAnswers(registration.formAnswers);
  const previousName = typeof previousAnswers[nameFieldKey] === 'string'
    ? previousAnswers[nameFieldKey] as string
    : registration.displayName;
  return normalizeAttendanceIdentity(previousName) === normalizeAttendanceIdentity(displayName) &&
    attendeeDepartment(fields, previousAnswers) === attendeeDepartment(fields, answers);
}

export function findSameNameDepartmentRegistrations<T extends AttendanceIdentityRegistration>({
  fields,
  nameFieldKey,
  displayName,
  answers,
  registrations,
  mac,
}: {
  fields: FormFieldDefinition[];
  nameFieldKey: string;
  displayName: string;
  answers: Record<string, unknown>;
  registrations: T[];
  mac: string;
}): T[] {
  const name = normalizeAttendanceIdentity(displayName);
  if (!name) return [];
  return registrations.filter(registration => {
    if (registration.primaryMac.trim().toLowerCase().replace(/-/g, ':') === mac.trim().toLowerCase().replace(/-/g, ':')) return false;
    return sameAttendanceNameAndDepartment({ fields, nameFieldKey, displayName, answers, registration });
  });
}

export function findSameNameDepartmentRegistration<T extends AttendanceIdentityRegistration>(args: {
  fields: FormFieldDefinition[];
  nameFieldKey: string;
  displayName: string;
  answers: Record<string, unknown>;
  registrations: T[];
  mac: string;
}): T | null {
  return findSameNameDepartmentRegistrations(args)[0] || null;
}

export function attendanceDepartmentValue(fields: FormFieldDefinition[], answers: Record<string, unknown>): string {
  const field = findDepartmentField(fields);
  const value = field ? answers[field.id] : undefined;
  return typeof value === 'string' ? value.trim() : '';
}
