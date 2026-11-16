import {describe, expect, it} from 'vitest';
import {attendanceExportFilename, attendanceExportDisposition, downloadFilename} from '@/lib/attendance/export-filename';

describe('attendance download names', () => {
  it('uses the meeting start date in Vietnam and preserves Vietnamese', () => {
    expect(attendanceExportFilename('Họp giao ban', '2026-09-09T18:00:00Z')).toBe('Điểm danh - Họp giao ban - 2026-09-10.xlsx');
  });
  it('removes unsafe filename characters and limits meeting names by code points', () => {
    const name = attendanceExportFilename('../Họp\\: *?"<>|\r\n', '2026-09-09T08:00:00Z');
    expect(name).not.toMatch(/[\\/:*?"<>|\r\n]/);
    expect(attendanceExportFilename('😀'.repeat(130), '2026-09-09T08:00:00Z')).toBe(`Điểm danh - ${'😀'.repeat(120)} - 2026-09-09.xlsx`);
  });
  it('round trips UTF8 through disposition with a safe ASCII fallback', () => {
    const name = 'Điểm danh - Họp giao ban - 2026-09-10.xlsx';
    const header = attendanceExportDisposition(name);
    expect(header).toContain('filename="Diem danh - Hop giao ban - 2026-09-10.xlsx"');
    expect(header).toContain("filename*=UTF-8''");
    expect(downloadFilename(header)).toBe(name);
    expect(downloadFilename('attachment; filename="report.xlsx"')).toBe('report.xlsx');
    expect(downloadFilename("attachment; filename*=UTF-8''%GG")).toBe('Điểm danh.xlsx');
    expect(downloadFilename(null)).toBe('Điểm danh.xlsx');
  });
});
