import {describe, expect, it, vi} from 'vitest';
import ExcelJS from 'exceljs';
import {NextRequest} from 'next/server';
const {db} = vi.hoisted(() => ({db: {attendanceSession: {findUnique: vi.fn()}}}));
vi.mock('@/lib/prisma', () => ({prisma: db}));
vi.mock('@/lib/api-access', () => ({withPermission: (_: string, handler: unknown) => handler}));
import {GET} from '@/app/api/attendance/sessions/[id]/export/route';

describe('attendance Excel export response', () => {
  it('returns a readable UTF8 meeting filename and the real workbook', async () => {
    db.attendanceSession.findUnique.mockResolvedValue({
      id: 'meeting', name: 'Họp giao ban', status: 'ACTIVE', location: 'Tầng 11', campaignId: null,
      unifiSite: 'default', ssid: 'WIFI PHÒNG HỌP', wlanConfId: null, targetApMacs: ['a4:f8:ff:32:b4:b7'],
      formSchema: [], nameFieldKey: 'name', idFieldKey: 'code', dialogTitle: null, dialogDescription: null,
      confirmButtonText: null, successMessage: null, warningThresholdMinutes: 15,
      startTime: new Date('2026-09-09T18:00:00Z'), endTime: new Date('2026-09-10T02:00:00Z'), endedAt: null,
      createdAt: new Date('2026-09-08T00:00:00Z'), updatedAt: new Date('2026-09-09T18:00:00Z'),
      campaign: null, registrations: [], logs: [],
    });
    const response = await GET(new NextRequest('http://localhost/api/attendance/sessions/meeting/export'), {params: Promise.resolve({id: 'meeting'})});
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('spreadsheetml');
    const disposition = response.headers.get('content-disposition')!;
    expect(disposition).toContain('filename="Diem danh - Hop giao ban - 2026-09-10.xlsx"');
    expect(disposition).toContain("filename*=UTF-8''%C4%90i%E1%BB%83m%20danh");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    expect(workbook.worksheets.map(sheet => sheet.name)).toEqual(['Điểm danh', 'Chi tiết kỹ thuật', 'Lịch sử ra vào', 'Nhật ký', 'Thông tin buổi họp']);
    expect(JSON.stringify(workbook.getWorksheet('Thông tin buổi họp')!.getSheetValues())).toContain('PHÒNG HỌP T11 - 2');
  });
});
