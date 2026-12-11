import ExcelJS from 'exceljs';
import {
  AttendanceSessionDto,
  AttendanceRegistrationDto,
  AttendanceIntervalDto,
  AttendanceLogDto,
  AttendanceDeviceHistoryDto,
} from '@/types/attendance';
import { totalBreakMinutes as computeTotalBreakMinutes } from './observations';

/**
 * Format a Date or ISO string into Asia/Ho_Chi_Minh timezone
 */
export function formatVietnamTime(date: Date | string | null | undefined): string {
  if (!date) return '-';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '-';

  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

/**
 * Format seconds to readable hours/minutes
 */
export function formatDurationMinutes(seconds: number): string {
  if (!seconds || seconds <= 0) return '0 phút';
  const mins = Math.floor(seconds / 60);
  const remainingSecs = seconds % 60;
  if (mins === 0) return `${remainingSecs}s`;
  return `${mins} phút ${remainingSecs > 0 ? `${remainingSecs}s` : ''}`.trim();
}

/**
 * Sanitize text to prevent Excel Formula Injection (=, +, -, @)
 */
function sanitizeExcelText(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val).trim();
  if (/^[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export interface AttendanceExportData {
  session: AttendanceSessionDto;
  registrations: AttendanceRegistrationDto[];
  intervals: (AttendanceIntervalDto & { registrationName: string; identityValue: string })[];
  logs: AttendanceLogDto[];
  deviceHistories: (AttendanceDeviceHistoryDto & { registrationName: string; identityValue: string })[];
  isDraftOrActive?: boolean;
}

/**
 * Generate compact attendance tables and a separate session information sheet
 */
export async function generateAttendanceExcelWorkbook(data: AttendanceExportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hệ thống WiFi Marketing & Điểm danh họp - NXB Chính trị Quốc gia Sự thật';
  workbook.created = new Date();

  const isTemporary = data.session.status !== 'ENDED';

  const apName = (mac?: string | null, name?: string | null) => name || data.session.targetAps?.find(ap => ap.mac.toLowerCase() === mac?.toLowerCase())?.name || mac || '-';

  // Define brand colors
  const primaryNavy = '1E3A8A';
  const lightHeaderBg = 'F1F5F9';
  const borderThin = {
    top: { style: 'thin', color: { argb: 'CBD5E1' } },
    left: { style: 'thin', color: { argb: 'CBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'CBD5E1' } },
    right: { style: 'thin', color: { argb: 'CBD5E1' } },
  } as const;

  // =========================================================================
  // SHEET 1: TỔNG HỢP (SUMMARY)
  // =========================================================================
  const sheetSummary = workbook.addWorksheet('Điểm danh', {
    views: [{ showGridLines: true }],
  });

  // Keep the reading sheet a simple table. Session metadata has its own tab.
  const effectiveEndDisplay=data.session.endedAt?formatVietnamTime(data.session.endedAt)
    :data.session.endTime&&!String(data.session.endTime).startsWith('2099-')?formatVietnamTime(data.session.endTime):'Chưa kết thúc';
  const totalBreakMinutes=computeTotalBreakMinutes(data.session.breaks);
  const identityField=data.session.formSchema.find(f=>f.id===data.session.idFieldKey||f.isIdentifier);
  const normalizeLabel=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const showIdentifier=!!identityField&&identityField.id!==data.session.nameFieldKey&&!identityField.isDisplayName
    &&!['ho va ten','ho ten','ten'].includes(normalizeLabel(identityField.label))
    &&!data.registrations.every(reg=>reg.identityValue.trim()===reg.displayName.trim());

  // Dynamic extra form fields
  const dynamicFields = (data.session.formSchema || []).filter(
    (f) => !f.isDisplayName && !f.isIdentifier && f.id !== data.session.nameFieldKey && f.id !== data.session.idFieldKey
  );

  // Table starts at row 1, matching the technical detail sheet.
  const headers = [
    'STT',
    'Họ và tên',
    ...(showIdentifier?[sanitizeExcelText(identityField?.label || 'Mã định danh')]:[]),
    ...dynamicFields.map((f) => sanitizeExcelText(f.label)),
    'Lần vào đầu',
    'Thời điểm ra gần nhất',
    'Tổng hiện diện (phút)',
    'Tổng vắng mặt (phút)',
    'Không xác định (phút)',
    'Kết quả',
  ];

  const headerRow = sheetSummary.getRow(1);
  headerRow.values = headers;
  headerRow.height = 32;

  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: primaryNavy },
    };
    cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = borderThin;
  });

  // Table Data
  data.registrations.forEach((reg, index) => {
    const extraAnswers = dynamicFields.map((f) => {
      const val = reg.formAnswers?.[f.id];
      return sanitizeExcelText(val);
    });

    // Result is a verdict on the whole meeting, not the live status: absence beyond the
    // session threshold (15 phút by default) fails, everything else is full attendance.
    const absentMinutes = Math.round(reg.totalAbsentSeconds / 60);
    const overAllowed = absentMinutes > data.session.warningThresholdMinutes;
    const resultLabel = overAllowed ? 'Quá thời gian cho phép' : 'Tham gia đủ';

    // Determine latest out / disconnect time
    const regIntervals = data.intervals.filter((i) => i.registrationId === reg.id);
    const lastLeftInterval = regIntervals.filter(i=>i.status==='PRESENT' && i.leftAt).sort((a,b)=>Date.parse(b.leftAt!)-Date.parse(a.leftAt!))[0];
    const lastLeftTime = reg.absentStartedAt || lastLeftInterval?.leftAt;

    const row = sheetSummary.addRow([
      index + 1,
      sanitizeExcelText(reg.displayName),
      ...(showIdentifier?[sanitizeExcelText(reg.identityValue)]:[]),
      ...extraAnswers,
      formatVietnamTime(reg.firstSeenAt),
      formatVietnamTime(lastLeftTime),
      Math.round(reg.totalPresentSeconds / 60),
      absentMinutes,
      Math.round((reg.totalUnknownSeconds || 0) / 60),
      resultLabel,
    ]);

    const textColumns=[reg.displayName,...extraAnswers];
    row.height=Math.max(24,Math.min(60,Math.max(...textColumns.map(value=>Math.ceil(String(value).length/32)))*15));
    row.eachCell((cell, colNumber) => {
      cell.border = borderThin;
      cell.font = { name: 'Arial', size: 10 };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 || colNumber > headers.length-4 ? 'center' : 'left',
        wrapText:true,
      };

      // Ensure text format for employee code / MAC
      if (showIdentifier && colNumber === 3) {
        cell.numFmt = '@';
      }
    });

    // Colorize status cell
    row.getCell(headers.length).font = { color: { argb: overAllowed ? 'B91C1C' : '047857' }, bold: true };
  });

  // Do not let long titles or merged metadata expand every column to 45 chars.
  const summaryWidths=[7,28,...(showIdentifier?[22]:[]),...dynamicFields.map(()=>32),24,24,18,18,20,24];
  sheetSummary.columns.forEach((column,index)=>{column.width=summaryWidths[index]??24;});

  const sheetTechnical = workbook.addWorksheet('Chi tiết kỹ thuật');
  sheetTechnical.getRow(1).values = ['STT', 'Họ và tên', 'Mã định danh', 'Thiết bị chính (MAC)', 'Hệ điều hành / Loại máy', 'Lần thấy cuối', 'Số cảnh báo đỏ', 'Lịch sử đổi thiết bị'];
  data.registrations.forEach((reg, index) => {
    const history = data.deviceHistories.filter(h => h.registrationId === reg.id)
      .map(h => `${formatVietnamTime(h.createdAt)}: ${h.oldMac} → ${h.newMac}; ${h.reason || ''}; ${h.performedBy}`).join('\n');
    sheetTechnical.addRow([index + 1, sanitizeExcelText(reg.displayName), sanitizeExcelText(reg.identityValue),
      sanitizeExcelText(reg.primaryMac), sanitizeExcelText(reg.deviceVendor || reg.deviceOs || 'WiFi Device'),
      formatVietnamTime(reg.lastSeenAt), reg.warningCount,
      sanitizeExcelText(history)]);
  });
  sheetTechnical.getRow(1).eachCell(cell => {
    cell.font = {bold: true, color: {argb: 'FFFFFF'}};
    cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: primaryNavy}};
  });
  sheetTechnical.columns.forEach((column, index) => {column.width = [8, 28, 22, 24, 28, 26, 16, 65][index];});
  sheetTechnical.eachRow(row => row.eachCell(cell => {cell.alignment = {vertical: 'middle', wrapText: true}; cell.border = borderThin;}));

  // =========================================================================
  // SHEET 2: LỊCH SỬ RA/VÀO (INTERVALS)
  // =========================================================================
  const sheetIntervals = workbook.addWorksheet('Lịch sử ra vào', {
    views: [{ showGridLines: true }],
  });

  sheetIntervals.mergeCells('A1:H1');
  const intTitle = sheetIntervals.getCell('A1');
  intTitle.value = `NHẬT KÝ CHI TIẾT CÁC KHOẢNG HIỆN DIỆN VÀ RỜI PHÒNG`;
  intTitle.font = { name: 'Arial', size: 14, bold: true, color: { argb: primaryNavy } };
  intTitle.alignment = { horizontal: 'center' };

  const intervalHeaders = [
    'STT',
    'Mã định danh',
    'Tên người tham dự',
    'AP kết nối',
    'Thời điểm vào',
    'Thời điểm ra',
    'Thời lượng (phút)',
    'Trạng thái khoảng',
  ];

  const intHeaderRow = sheetIntervals.getRow(3);
  intHeaderRow.values = intervalHeaders;
  intHeaderRow.height = 28;
  intHeaderRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: '334155' },
    };
    cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = borderThin;
  });

  data.intervals.forEach((interval, idx) => {
    const durationMins = interval.durationSeconds
      ? Math.round(interval.durationSeconds / 60)
      : interval.leftAt
        ? Math.round(
            (new Date(interval.leftAt).getTime() - new Date(interval.joinedAt).getTime()) / 60000
          )
        : '-';

    const intRow = sheetIntervals.addRow([
      idx + 1,
      sanitizeExcelText(interval.identityValue),
      sanitizeExcelText(interval.registrationName),
      sanitizeExcelText(apName(interval.apMac, interval.apName)),
      formatVietnamTime(interval.joinedAt),
      formatVietnamTime(interval.leftAt),
      durationMins,
      interval.status === 'PRESENT' ? 'Hiện diện' : interval.status === 'ABSENT' ? 'Vắng mặt' : 'Không xác định',
    ]);

    intRow.height = 22;
    intRow.eachCell((cell, colNum) => {
      cell.border = borderThin;
      cell.font = { name: 'Arial', size: 10 };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNum === 1 || colNum >= 5 ? 'center' : 'left',
      };
      if (colNum === 2) cell.numFmt = '@';
    });
  });

  sheetIntervals.columns.forEach((column) => {
    let maxLen = 14;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      if(cell.isMerged)return;
      const len = cell.value ? String(cell.value).length : 0;
      if (len > maxLen) maxLen = Math.min(len + 4, 40);
    });
    column.width = maxLen;
  });

  // =========================================================================
  // SHEET 3: SỰ CỐ VÀ ĐIỀU CHỈNH (AUDIT & INCIDENTS)
  // =========================================================================
  const sheetAudit = workbook.addWorksheet('Nhật ký', {
    views: [{ showGridLines: true }],
  });

  sheetAudit.mergeCells('A1:G1');
  const auditTitle = sheetAudit.getCell('A1');
  auditTitle.value = `NHẬT KÝ SỰ CỐ, CẢNH BÁO VÀ ĐỔI THIẾT BỊ`;
  auditTitle.font = { name: 'Arial', size: 14, bold: true, color: { argb: primaryNavy } };
  auditTitle.alignment = { horizontal: 'center' };

  const auditHeaders = [
    'STT',
    'Thời gian',
    'Loại sự kiện',
    'Người liên quan / Đối tượng',
    'Chi tiết / Thông điệp',
    'Thiết bị cũ / mới',
    'Người thực hiện',
  ];

  const auditHeaderRow = sheetAudit.getRow(3);
  auditHeaderRow.values = auditHeaders;
  auditHeaderRow.height = 28;
  auditHeaderRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: '475569' },
    };
    cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = borderThin;
  });

  // Filter logs for all relevant connection & audit events
  const auditEvents = data.logs.filter((l) =>
    [
      'DISCONNECT',
      'CONNECT',
      'RECONNECT',
      'ALERT_TRIGGERED',
      'RECOVERED',
      'DEVICE_CHANGE',
      'SYSTEM_SYNC',
      'SESSION_START',
      'SESSION_END',
    ].includes(l.type)
  );

  auditEvents.forEach((log, idx) => {
    const typeLabel =
      log.type === 'DISCONNECT'
        ? 'Rời phòng / Mất kết nối'
        : log.type === 'CONNECT'
          ? 'Kết nối phòng họp (Vào)'
          : log.type === 'RECONNECT'
            ? 'Kết nối lại phòng họp'
            : log.type === 'ALERT_TRIGGERED'
              ? `Cảnh báo đỏ (≥ ${data.session.warningThresholdMinutes}p)`
              : log.type === 'RECOVERED'
                ? 'Quay lại sau cảnh báo'
                : log.type === 'DEVICE_CHANGE'
                  ? 'Đổi thiết bị chính'
                  : log.type === 'SYSTEM_SYNC'
                    ? 'Đồng bộ / Điều chỉnh hệ thống'
                    : log.type;

    const devInfo =
      log.type === 'DEVICE_CHANGE' && log.details
        ? `${log.details.oldMac || ''} → ${log.details.newMac || ''}`
        : log.details?.mac || '-';

    const row = sheetAudit.addRow([
      idx + 1,
      formatVietnamTime(log.createdAt),
      typeLabel,
      sanitizeExcelText(log.registrationName || 'Hệ thống'),
      sanitizeExcelText(log.message),
      sanitizeExcelText(devInfo),
      sanitizeExcelText(log.details?.performedBy || 'Tự động'),
    ]);

    row.height = 22;
    row.eachCell((cell, colNum) => {
      cell.border = borderThin;
      cell.font = { name: 'Arial', size: 10 };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNum === 1 || colNum === 2 ? 'center' : 'left',
      };
    });

    if (log.type === 'ALERT_TRIGGERED') {
      row.getCell(3).font = { color: { argb: 'DC2626' }, bold: true };
    } else if (log.type === 'DISCONNECT') {
      row.getCell(3).font = { color: { argb: 'D97706' }, bold: true };
    } else if (log.type === 'CONNECT' || log.type === 'RECONNECT') {
      row.getCell(3).font = { color: { argb: '059669' }, bold: true };
    } else if (log.type === 'SYSTEM_SYNC') {
      row.getCell(3).font = { color: { argb: '2563EB' } };
    }
  });

  sheetAudit.columns.forEach((column) => {
    let maxLen = 14;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      if(cell.isMerged)return;
      const len = cell.value ? String(cell.value).length : 0;
      if (len > maxLen) maxLen = Math.min(len + 4, 50);
    });
    column.width = maxLen;
  });

  for (const [sheet, headerRowNumber] of [[sheetSummary, 1], [sheetTechnical, 1], [sheetIntervals, 3], [sheetAudit, 3]] as const) {
    sheet.views = [{state:'normal',showGridLines:false,zoomScale:100}];
    const lastColumn = sheet.getRow(headerRowNumber).cellCount;
    sheet.autoFilter = {from: {row: headerRowNumber, column: 1}, to: {row: Math.max(headerRowNumber, sheet.rowCount), column: lastColumn}};
    sheet.pageSetup = {paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      printArea: `A1:${sheet.getColumn(lastColumn).letter}${sheet.rowCount}`};
    sheet.headerFooter.oddHeader = isTemporary ? '&CBẢN TẠM THỜI — CHƯA CHỐT SỐ LIỆU' : '&CBÁO CÁO ĐIỂM DANH';
    sheet.headerFooter.oddFooter = '&LĐiểm danh cuộc họp&RTrang &P / &N';
  }

  const sheetInfo=workbook.addWorksheet('Thông tin buổi họp',{views:[{state:'normal',showGridLines:false}]});
  sheetInfo.columns=[{header:'Thông tin',width:26},{header:'Nội dung',width:100}];
  sheetInfo.addRows([
    ['Tên buổi họp',sanitizeExcelText(data.session.name)],
    ['Địa điểm',sanitizeExcelText(data.session.location || '-')],
    ['Bắt đầu',formatVietnamTime(data.session.startTime)],
    ['Kết thúc',effectiveEndDisplay],
    ['Trạng thái số liệu',isTemporary?'Tạm thời — buổi họp chưa kết thúc':'Đã kết thúc và chốt số liệu'],
    ['WiFi',sanitizeExcelText(data.session.ssid)],
    ['AP',sanitizeExcelText(data.session.targetApMacs.map(mac=>apName(mac)).join(', '))],
    ['Ngưỡng vắng',`${data.session.warningThresholdMinutes} phút liên tục (trừ giải lao)`],
    ['Cách tính Kết quả',`Tổng vắng mặt quá ${data.session.warningThresholdMinutes} phút: "Quá thời gian cho phép"; còn lại: "Tham gia đủ".`],
    ['Giải lao',`${totalBreakMinutes} phút`],
    ['Thời điểm xuất',formatVietnamTime(workbook.created)],
    ['Ghi chú','Thời gian theo giờ Việt Nam. Các cột thời lượng là phút, làm tròn từ giây.'],
  ]);
  for(const sheet of workbook.worksheets){
    sheet.eachRow(row=>row.eachCell(cell=>{cell.font={name:'Arial',size:10,...cell.font};}));
  }
  sheetInfo.eachRow((row,index)=>{row.height=index===2?46:26;row.eachCell(cell=>{cell.border=borderThin;cell.alignment={vertical:'middle',wrapText:true};});});
  sheetInfo.getRow(1).eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:primaryNavy}};cell.font={name:'Arial',size:11,bold:true,color:{argb:'FFFFFF'}};});

  // Return workbook as node Buffer
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
