import { createHash } from 'node:crypto';
import { normalizeAttendanceIdentity, normalizeAttendancePhone } from './identity';

/** Opaque, stable DB uniqueness key; never expose attendee phone or ID in an index value. */
export function attendanceIdentityKey({
  displayName,
  department,
  identityValue,
  phone,
}: {
  displayName: string;
  department: string;
  identityValue: string;
  phone?: string;
}): string {
  const name = normalizeAttendanceIdentity(displayName);
  const normalizedIdentity = normalizeAttendanceIdentity(identityValue);
  const payload = {
    name,
    department: normalizeAttendanceIdentity(department),
    // Preserve true employee identifiers while permitting name-based forms to
    // distinguish equal names by department and, when needed, phone.
    identifier: normalizedIdentity && normalizedIdentity !== name ? normalizedIdentity : '',
    phone: normalizeAttendancePhone(phone),
  };
  return `attendee:${createHash('sha256').update(JSON.stringify(payload)).digest('hex')}`;
}
