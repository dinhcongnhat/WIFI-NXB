import {expect,it} from 'vitest';
import {formatVietnamDateTime,formatVietnamTime,isoToVietnamInput,vietnamHour,vietnamInputToIso} from '@/lib/vietnam-time';
import {isoToLocalDateTime,localDateTimeToIso} from '@/lib/attendance/constants';
it('treats datetime-local values as Vietnam time regardless of the server or browser zone',()=>{
 expect(vietnamInputToIso('2026-11-17T11:30')).toBe('2026-11-17T04:30:00.000Z');
 expect(isoToVietnamInput('2026-11-17T04:30:00.000Z')).toBe('2026-11-17T11:30');
 expect(localDateTimeToIso('2026-11-17T23:30')).toBe('2026-11-17T16:30:00.000Z');
 expect(isoToLocalDateTime('2026-11-16T17:30:00.000Z')).toBe('2026-11-17T00:30');
 expect(()=>vietnamInputToIso('')).toThrow();expect(()=>vietnamInputToIso('17/11/2026 11:30')).toThrow();
});
it('formats log times and hours in UTC+7 (17/11 incident: 16:30Z was printed as 16:30)',()=>{
 const closing=new Date('2026-11-17T16:30:00.000Z');
 expect(formatVietnamDateTime(closing)).toContain('23:30:00');expect(formatVietnamDateTime(closing)).toContain('17/11/2026');
 expect(formatVietnamTime(new Date('2026-11-17T06:30:00.000Z'))).toBe('13:30');
 expect(vietnamHour(new Date('2026-11-17T01:30:00.000Z'))).toBe(8);
 expect(vietnamHour(new Date('2026-11-16T18:00:00.000Z'))).toBe(1);
});
