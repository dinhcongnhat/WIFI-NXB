import { describe, expect, it } from 'vitest';
import type { FormFieldDefinition } from '@/types/attendance';
import {
  findDepartmentField,
  findPhoneField,
  findSameNameDepartmentRegistration,
  normalizeAttendanceIdentity,
  requireDuplicateAttendeePhoneField,
  readAttendancePhone,
} from '@/lib/attendance/identity';
import { attendanceIdentityKey } from '@/lib/attendance/identity-key';

const fields: FormFieldDefinition[] = [
  { id: 'fullname', label: 'Họ và tên', type: 'text', required: true },
  { id: 'work_unit', label: 'Cơ quan / Đơn vị công tác', type: 'text', required: true },
];

describe('meeting attendee identity', () => {
  it('normalizes accents, case, punctuation, and repeated whitespace for matching', () => {
    expect(normalizeAttendanceIdentity('  NGUYỄN   Duy Trinh ')).toBe('nguyen duy trinh');
  });

  it('detects department and phone fields from Vietnamese form labels', () => {
    expect(findDepartmentField(fields)?.id).toBe('work_unit');
    expect(findPhoneField([
      { id: 'contact', label: 'Số điện thoại liên hệ', type: 'text', required: false },
    ])?.id).toBe('contact');
  });

  it('adds a required phone field only when asked, or makes the configured phone field required', () => {
    const dynamicFields = requireDuplicateAttendeePhoneField(fields);
    expect(dynamicFields).toHaveLength(fields.length + 1);
    expect(dynamicFields.at(-1)).toMatchObject({ id: '__duplicate_attendee_phone', type: 'phone', required: true });
    const configured = { id: 'mobile', label: 'Số điện thoại', type: 'phone' as const, required: false };
    expect(requireDuplicateAttendeePhoneField([...fields, configured]).find(field => field.id === 'mobile')?.required).toBe(true);
  });

  it('does not treat same-name attendees from different departments as duplicates', () => {
    const previous = {
      primaryMac: '02:00:00:00:00:01',
      displayName: 'Nguyễn Duy Trinh',
      formAnswers: { fullname: 'Nguyễn Duy Trinh', work_unit: 'Phòng Biên tập' },
    };

    expect(findSameNameDepartmentRegistration({ fields, nameFieldKey: 'fullname', displayName: 'Nguyễn Duy Trinh', answers: { fullname: 'Nguyễn Duy Trinh', work_unit: 'Phòng Kế toán' }, registrations: [previous], mac: '02:00:00:00:00:02' })).toBeNull();
  });

  it('finds same-name and same-department attendees across private MAC addresses', () => {
    const previous = {
      primaryMac: '02:00:00:00:00:01',
      displayName: 'Nguyễn Duy Trinh',
      formAnswers: { fullname: 'NGUYEN DUY TRINH', work_unit: 'Phong Bien tap' },
    };

    expect(findSameNameDepartmentRegistration({ fields, nameFieldKey: 'fullname', displayName: 'Nguyễn Duy Trinh', answers: { fullname: 'Nguyễn Duy Trinh', work_unit: 'Phòng Biên tập' }, registrations: [previous], mac: '02:00:00:00:00:02' })).toEqual(previous);
  });

  it('builds distinct opaque keys for departments and phone-disambiguated attendees', () => {
    const base = { displayName: 'Nguyễn Duy Trinh', department: 'Phòng Biên tập', identityValue: 'Nguyễn Duy Trinh' };
    expect(attendanceIdentityKey(base)).toBe(attendanceIdentityKey({ ...base, displayName: 'NGUYEN DUY TRINH', department: 'Phong Bien tap  ' }));
    expect(attendanceIdentityKey(base)).not.toBe(attendanceIdentityKey({ ...base, department: 'Phòng Kế toán' }));
    expect(attendanceIdentityKey({ ...base, phone: '0912 345 678' })).not.toBe(attendanceIdentityKey({ ...base, phone: '0987 654 321' }));
  });

  it('reads and canonicalizes phone answers from configured or duplicate-only fields', () => {
    expect(readAttendancePhone(fields, { __duplicate_attendee_phone: '+84 (912) 345-678' })).toEqual({ value: '+84 (912) 345-678', normalized: '0912345678' });
    expect(readAttendancePhone(fields, {})).toBeNull();
  });
});
