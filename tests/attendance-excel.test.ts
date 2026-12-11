import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import {
  generateAttendanceExcelWorkbook,
  AttendanceExportData,
  formatVietnamTime,
  formatDurationMinutes,
} from '@/lib/attendance/excel';

describe('Attendance Excel Workbook Generator', () => {
  const mockData: AttendanceExportData = {
    session: {
      id: 'session-123',
      name: 'Họp giao ban Tầng 11',
      location: 'Hội trường Tầng 11',
      unifiSite: 'default',
      ssid: 'HOP_TANG_11',
      targetApMacs: ['70:a7:41:e8:a2:33', '70:a7:41:e8:a2:34'],
      formSchema: [
        {
          id: 'fullname',
          type: 'text',
          label: 'Họ và tên',
          required: true,
          isDisplayName: true,
          isIdentifier: false,
        },
        {
          id: 'employee_code',
          type: 'text',
          label: 'Mã nhân viên',
          required: true,
          isDisplayName: false,
          isIdentifier: true,
        },
        {
          id: 'dept',
          type: 'text',
          label: 'Phòng ban',
          required: false,
          isDisplayName: false,
          isIdentifier: false,
        },
      ],
      nameFieldKey: 'fullname',
      idFieldKey: 'employee_code',
      dialogTitle: 'Điểm danh cuộc họp',
      confirmButtonText: 'Xác nhận',
      successMessage: 'Thành công',
      warningThresholdMinutes: 15,
      status: 'ENDED',
      startTime: '2026-09-09T08:00:00Z',
      endTime: '2026-09-09T11:00:00Z',
      endedAt: '2026-09-09T11:05:00Z',
      createdAt: '2026-09-09T07:30:00Z',
      updatedAt: '2026-09-09T11:05:00Z',
    },
    registrations: [
      {
        id: 'reg-1',
        sessionId: 'session-123',
        identityValue: '012345', // Leading zero test
        displayName: 'Nguyễn Văn A',
        formAnswers: { dept: '=CMD|calc' }, // Formula injection test
        primaryMac: '70:a7:41:11:22:33',
        deviceVendor: 'Apple iPhone',
        firstSeenAt: '2026-09-09T08:02:00Z',
        lastSeenAt: '2026-09-09T10:55:00Z',
        currentApMac: '70:a7:41:e8:a2:33',
        status: 'PRESENT',
        totalPresentSeconds: 10200,
        totalAbsentSeconds: 180,
        totalUnknownSeconds: 0,
        warningCount: 0,
        consecutiveMissCount: 0,
        createdAt: '2026-09-09T08:02:00Z',
        updatedAt: '2026-09-09T10:55:00Z',
      },
    ],
    intervals: [
      {
        id: 'int-1',
        registrationId: 'reg-1',
        registrationName: 'Nguyễn Văn A',
        identityValue: '012345',
        apMac: '70:a7:41:e8:a2:33',
        joinedAt: '2026-09-09T08:02:00Z',
        leftAt: '2026-09-09T10:55:00Z',
        durationSeconds: 10380,
        status: 'PRESENT',
      },
    ],
    logs: [
      {
        id: 'log-1',
        sessionId: 'session-123',
        registrationName: 'Nguyễn Văn A',
        type: 'REGISTER',
        message: 'Nguyễn Văn A đã hoàn tất biểu mẫu điểm danh',
        createdAt: '2026-09-09T08:02:00Z',
      },
      {
        id: 'log-2',
        sessionId: 'session-123',
        registrationName: 'Nguyễn Văn A',
        type: 'DEVICE_CHANGE',
        message: 'Admin đổi thiết bị cho Nguyễn Văn A',
        details: { oldMac: '70:a7:41:11:22:33', newMac: '70:a7:41:99:88:77', performedBy: 'Admin' },
        createdAt: '2026-09-09T09:15:00Z',
      },
      {
        id: 'log-3',
        sessionId: 'session-123',
        registrationName: 'Nguyễn Văn A',
        type: 'DISCONNECT',
        message: 'Thiết bị ngắt kết nối khỏi mạng WiFi họp',
        details: { mac: '70:a7:41:99:88:77' },
        createdAt: '2026-09-09T09:30:00Z',
      },
      {
        id: 'log-4',
        sessionId: 'session-123',
        registrationName: 'Nguyễn Văn A',
        type: 'RECONNECT',
        message: 'Thiết bị đã kết nối lại vào mạng WiFi họp',
        details: { mac: '70:a7:41:99:88:77' },
        createdAt: '2026-09-09T09:35:00Z',
      },
    ],
    deviceHistories: [
      {
        id: 'dh-1',
        registrationId: 'reg-1',
        registrationName: 'Nguyễn Văn A',
        identityValue: '012345',
        oldMac: '70:a7:41:11:22:33',
        newMac: '70:a7:41:99:88:77',
        reason: 'Hết pin điện thoại',
        performedBy: 'Admin',
        createdAt: '2026-09-09T09:15:00Z',
      },
    ],
  };

  it('generates a valid 4-sheet Excel workbook with correct metadata and sanitization', async () => {
    const buffer = await generateAttendanceExcelWorkbook(mockData);
    expect(buffer).toBeDefined();
    expect(buffer.length).toBeGreaterThan(1000);

    // Read back workbook
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);

    // Verify all report sheets exist
    // Layout 16/11: four data tabs plus the meeting information tab.
    expect(workbook.worksheets.length).toBe(5);
    expect(workbook.getWorksheet('Điểm danh')).toBeDefined();
    expect(JSON.stringify(workbook.getWorksheet('Thông tin buổi họp')!.getSheetValues())).toContain('Họp giao ban Tầng 11');
    expect(workbook.getWorksheet('Lịch sử ra vào')).toBeDefined();
    expect(workbook.getWorksheet('Nhật ký')).toBeDefined();

    // Verify Sheet 1 contents
    const sheet1 = workbook.getWorksheet('Điểm danh')!;
    // The table header starts at row 1.
    const headers = sheet1.getRow(1).values as string[];
    expect(headers).toContain('Thời điểm ra gần nhất');

    // First data row
    const row9 = sheet1.getRow(2);
    // STT
    expect(row9.getCell(1).value).toBe(1);
    // Identity with leading zeros
    expect(row9.getCell(3).value).toBe('012345');
    // Display name
    expect(row9.getCell(2).value).toBe('Nguyễn Văn A');
    // Formula sanitization check: "=CMD|calc" should be prepended with "'"
    expect(row9.getCell(4).value).toBe("'=CMD|calc");

    // Verify interval history contents
    const sheet2 = workbook.getWorksheet('Lịch sử ra vào')!;
    expect(sheet2.getCell('A1').value).toContain('NHẬT KÝ CHI TIẾT CÁC KHOẢNG HIỆN DIỆN');

    // Verify audit log contents
    const sheet3 = workbook.getWorksheet('Nhật ký')!;
    expect(sheet3.getCell('A1').value).toContain('NHẬT KÝ SỰ CỐ, CẢNH BÁO VÀ ĐỔI THIẾT BỊ');
    
    // Check DISCONNECT & RECONNECT entries
    let foundDisconnect = false;
    let foundReconnect = false;
    sheet3.eachRow((row) => {
      const eventType = row.getCell(3).value?.toString();
      if (eventType?.includes('Rời phòng / Mất kết nối')) foundDisconnect = true;
      if (eventType?.includes('Kết nối lại phòng họp')) foundReconnect = true;
    });
    expect(foundDisconnect).toBe(true);
    expect(foundReconnect).toBe(true);
  });

  it('keeps attendance readable and technical evidence separate with print settings', async () => {
    const data = structuredClone(mockData);
    data.session.status = 'ACTIVE';
    data.session.targetAps = [{mac: data.session.targetApMacs[0], name: 'Phòng họp 1'}];
    data.registrations[0].totalUnknownSeconds = 600;
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await generateAttendanceExcelWorkbook(data) as any);
    const summary = workbook.worksheets[0];
    expect(summary.name).toBe('Điểm danh');
    expect((summary.getRow(1).values as string[]).slice(1)).toEqual([
      'STT', 'Họ và tên', 'Mã nhân viên', 'Phòng ban', 'Lần vào đầu', 'Thời điểm ra gần nhất',
      'Tổng hiện diện (phút)', 'Tổng vắng mặt (phút)', 'Không xác định (phút)', 'Kết quả',
    ]);
    expect(summary.getRow(2).getCell(7).value).toBe(170);
    expect(summary.getRow(2).getCell(8).value).toBe(3);
    expect(summary.getRow(2).getCell(9).value).toBe(10);
    expect(summary.getRow(2).getCell(10).value).toBe('Tham gia đủ');
    const technical = JSON.stringify(workbook.getWorksheet('Chi tiết kỹ thuật')!.getSheetValues());
    expect(technical).not.toContain('AP cuối');
    expect(technical).not.toContain('Phòng họp 1');
    expect(technical).toContain('Hết pin điện thoại');
    expect(technical).toContain('70:a7:41:99:88:77');
    expect(JSON.stringify(workbook.getWorksheet('Thông tin buổi họp')!.getSheetValues())).toContain('Tạm thời');
    for (const sheet of workbook.worksheets.filter(sheet => sheet.name !== 'Thông tin buổi họp')) {
      // Layout 16/11: no frozen panes on any tab.
      expect(sheet.views[0].state).not.toBe('frozen');
      expect(sheet.autoFilter).toBeTruthy();
      expect(sheet.pageSetup.orientation).toBe('landscape');
      expect(sheet.headerFooter.oddHeader).toContain('TẠM THỜI');
    }
  });

  it('judges Kết quả by total absence against the threshold, never by live status (24/11)', async () => {
    const data = structuredClone(mockData);
    const reg = data.registrations[0];
    const result = async () => {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await generateAttendanceExcelWorkbook(data) as any);
      return workbook.worksheets[0].getRow(2).getCell(10).value;
    };
    reg.status = 'PRESENT'; reg.totalAbsentSeconds = 15 * 60;
    expect(await result()).toBe('Tham gia đủ');
    reg.status = 'TEMPORARY_ABSENT'; reg.totalAbsentSeconds = 5 * 60;
    expect(await result()).toBe('Tham gia đủ');
    reg.status = 'PRESENT'; reg.totalAbsentSeconds = 16 * 60;
    expect(await result()).toBe('Quá thời gian cho phép');
    data.session.warningThresholdMinutes = 20;
    expect(await result()).toBe('Tham gia đủ');
  });

  it('protects untrusted form labels and technical history from formulas', async () => {
    const data = structuredClone(mockData);
    data.session.formSchema[2].label = '=DANGEROUS()';
    data.session.formSchema[0].isDisplayName = false;
    data.session.formSchema[1].isIdentifier = false;
    data.registrations[0].deviceVendor = '@SUM(1,1)';
    data.registrations[0].displayName = '+DANGEROUS()';
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await generateAttendanceExcelWorkbook(data) as any);
    const summary = workbook.worksheets[0];
    expect(summary.getRow(1).getCell(4).value).toBe("'=DANGEROUS()");
    expect(summary.getRow(1).cellCount).toBe(10);
    expect(summary.getRow(2).getCell(2).value).toBe("'+DANGEROUS()");
    expect(workbook.getWorksheet('Chi tiết kỹ thuật')!.getRow(2).getCell(5).value).toBe("'@SUM(1,1)");
  });

  it('correctly formats Vietnam time and durations', () => {
    const vnTime = formatVietnamTime('2026-09-09T08:30:00Z');
    expect(vnTime).toBeDefined();
    expect(vnTime).toContain('2026');

    expect(formatDurationMinutes(0)).toBe('0 phút');
    expect(formatDurationMinutes(45)).toBe('45s');
    expect(formatDurationMinutes(300)).toBe('5 phút');
    expect(formatDurationMinutes(3665)).toBe('61 phút 5s');
  });
  it('reports unknown time separately and uses the configured alert threshold in audit labels', async()=>{
    const data=structuredClone(mockData);
    data.session.warningThresholdMinutes=5;
    data.registrations[0].totalUnknownSeconds=600;
    data.logs.push({id:'unknown',sessionId:data.session.id,type:'SYSTEM_SYNC',message:'Controller gián đoạn',createdAt:'2026-09-09T09:00:00Z'});
    data.logs.push({id:'alert-custom',sessionId:data.session.id,type:'ALERT_TRIGGERED',message:'Vắng quá ngưỡng',createdAt:'2026-09-09T09:05:00Z'});
    const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await generateAttendanceExcelWorkbook(data) as any);
    const summary=workbook.getWorksheet('Điểm danh')!;
    const headers=summary.getRow(1).values as string[];
    expect(headers).toContain('Không xác định (phút)');
    const audit=JSON.stringify(workbook.getWorksheet('Nhật ký')!.getSheetValues());
    expect(audit).not.toContain('Đồng bộ MikroTik');expect(audit).toContain('5p');
  });

});
