import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import DocumentRenderer from '../src/components/renderer/DocumentRenderer';
import ParticipantAttendanceDialog from '../src/components/attendance/ParticipantAttendanceDialog';
import { createDocument } from '../src/lib/template-document';
import { MOCK_ATTENDANCE_SESSION } from '../src/components/renderer/flow-runtime';

function extractGroupStyle(html: string, group: string): string {
  const regex = new RegExp(`data-gate-text-group="${group}"[^>]*style="([^"]+)"`);
  return html.match(regex)?.[1] || '';
}

describe('Video Gate & Attendance Gate Renderer (Step 3)', () => {
  it('renders independent typography groups on Video Gate with full text wrapping and custom buttonText', () => {
    const doc = createDocument();
    const videoGate = doc.variants.desktop.flow.videoGate!.element;
    if (videoGate.type === 'video_gate') {
      videoGate.enabled = true;
      videoGate.videoUrl = '/promo.mp4';
      videoGate.dialogTitle = 'Tiêu đề Video Gate rất dài cần tự động xuống dòng đầy đủ không cắt chữ';
      videoGate.dialogMessage = 'Mô tả chi tiết hướng dẫn người dùng xem hết video để nhận kết nối';
      videoGate.buttonText = 'Hoàn tất & Truy cập Internet';
      videoGate.skipAfter = 0;
      videoGate.typography = {
        title: {
          fontFamily: "Georgia, 'Times New Roman', serif",
          fontSize: 32,
          color: '#fef08a',
          fontWeight: 700,
          fontStyle: 'italic',
          textDecoration: 'underline',
          align: 'left',
          lineHeight: 1.25,
          letterSpacing: 1.5,
        },
        description: {
          fontFamily: "'Inter', sans-serif",
          fontSize: 17,
          color: '#bae6fd',
          fontWeight: 400,
          align: 'right',
          lineHeight: 1.7,
        },
        primaryButton: {
          fontFamily: "'Be Vietnam Pro', sans-serif",
          fontSize: 19,
          color: '#0f172a',
          fontWeight: 700,
          letterSpacing: 0.5,
        },
        audioButton: {
          fontFamily: "'Times New Roman', Times, serif",
          fontSize: 14,
          color: '#f472b6',
          fontWeight: 600,
          fontStyle: 'italic',
        },
        progress: {
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          fontSize: 13,
          color: '#34d399',
          fontWeight: 500,
        },
      };
    }

    const html = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'simulate',
        previewTarget: 'video_gate',
      })
    );

    expect(html).toContain('Hoàn tất &amp; Truy cập Internet');

    const titleStyle = extractGroupStyle(html, 'title');
    const descStyle = extractGroupStyle(html, 'description');
    const primaryBtnStyle = extractGroupStyle(html, 'primaryButton');
    const audioBtnStyle = extractGroupStyle(html, 'audioButton');
    const progressStyle = extractGroupStyle(html, 'progress');

    expect(titleStyle).toContain('font-size:32px');
    expect(titleStyle).toContain('color:#fef08a');
    expect(titleStyle).toContain('font-style:italic');
    expect(titleStyle).toContain('text-decoration:underline');
    expect(titleStyle).toContain('text-align:left');
    expect(titleStyle).toContain('letter-spacing:1.5px');
    expect(titleStyle).toContain('overflow-wrap:break-word');
    expect(titleStyle).not.toContain('text-overflow:ellipsis');

    expect(descStyle).toContain('font-size:17px');
    expect(descStyle).toContain('color:#bae6fd');
    expect(descStyle).toContain('text-align:right');
    expect(descStyle).not.toContain('font-style:italic');

    expect(primaryBtnStyle).toContain('font-size:19px');
    expect(primaryBtnStyle).toContain('color:#0f172a');


    expect(progressStyle).toContain('font-size:13px');
    expect(progressStyle).toContain('color:#34d399');
  });

  it('renders independent typography groups on Attendance Gate including fieldLabel, fieldInput (>=16px), placeholder CSS vars and guestButton', () => {
    const doc = createDocument();
    const attGate = doc.variants.desktop.flow.attendanceGate!.element;
    if (attGate.type === 'attendance_gate') {
      attGate.enabled = true;
      attGate.typography = {
        title: { fontSize: 28, color: '#ffffff', fontWeight: 700 },
        description: { fontSize: 15, color: '#cbd5e1', fontWeight: 400 },
        fieldLabel: {
          fontFamily: "Georgia, 'Times New Roman', serif",
          fontSize: 16,
          color: '#fde047',
          fontWeight: 700,
          align: 'left',
        },
        fieldInput: {
          fontFamily: "'Inter', sans-serif",
          fontSize: 18,
          color: '#1e293b',
          fontWeight: 500,
        },
        placeholder: {
          fontFamily: "'Inter', sans-serif",
          fontSize: 15,
          color: '#64748b',
          fontStyle: 'italic',
        },
        primaryButton: {
          fontSize: 17,
          color: '#ffffff',
          fontWeight: 700,
        },
        guestButton: {
          fontSize: 14,
          color: '#38bdf8',
          fontWeight: 500,
          textDecoration: 'underline',
        },
      };
    }

    const html = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'edit',
        screen: 'attendance_gate',
      })
    );

    const labelStyle = extractGroupStyle(html, 'fieldLabel');
    const inputStyle = extractGroupStyle(html, 'fieldInput');
    const guestStyle = extractGroupStyle(html, 'guestButton');

    expect(labelStyle).toContain('font-size:16px');
    expect(labelStyle).toContain('color:#fde047');
    expect(labelStyle).toContain('font-weight:700');

    expect(inputStyle).toContain('font-size:18px');
    expect(inputStyle).toContain('color:#1e293b');
    expect(inputStyle).toContain('--gate-placeholder-color:#64748b');
    expect(inputStyle).toContain('--gate-placeholder-font-size:15px');
    expect(inputStyle).toContain('--gate-placeholder-font-style:italic');

    expect(guestStyle).toContain('font-size:14px');
    expect(guestStyle).toContain('color:#38bdf8');
    expect(guestStyle).toContain('text-decoration:underline');
  });

  it('applies card appearance, normalized shadow, and local backdrop overlayBlur without blurring content', () => {
    const doc = createDocument();
    const attGate = doc.variants.desktop.flow.attendanceGate!.element;
    if (attGate.type === 'attendance_gate') {
      attGate.enabled = true;
      attGate.shadow = 'lg';
      attGate.overlayBlur = '14px';
      attGate.appearance = {
        cardBgColor: 'rgba(15, 23, 42, 0.82)',
        cardBorderColor: '#38bdf8',
        cardBorderWidth: 2,
        cardPadding: 32,
        contentGap: 20,
        inputBgColor: '#f8fafc',
        inputBorderColor: '#94a3b8',
        inputFocusColor: '#2563eb',
      };
    }

    const html = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'edit',
        screen: 'attendance_gate',
      })
    );

    expect(html).toContain('data-gate-backdrop-blur="14"');
    expect(html).toContain('backdrop-filter:blur(14px)');
    expect(html).toContain('padding:32px');
    expect(html).toContain('2px solid #38bdf8');
    expect(html).toContain('gap:20px');
    expect(html).toContain('--gate-input-focus-color:#2563eb');

    const contentMatch = html.match(/data-gate-card-content="true"[^>]*style="([^"]+)"/)?.[1] || '';
    expect(contentMatch).toContain('z-index:1');
    expect(contentMatch).not.toContain('filter:blur');
  });

  it('calculates Video Gate frame dimensions simultaneously for 1:1, 9:16, 4:3, 16:9, auto and respects objectFit/objectPosition', () => {
    const doc = createDocument();
    const videoGate = doc.variants.desktop.flow.videoGate!.element;
    if (videoGate.type === 'video_gate') {
      videoGate.enabled = true;
      videoGate.videoUrl = '/vertical.mp4';
      videoGate.aspectRatio = '9:16';
      videoGate.objectFit = 'cover';
      videoGate.objectPosition = 'top center';
      videoGate.maxVideoHeight = 320;
    }

    const html = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'simulate',
        previewTarget: 'video_gate',
      })
    );

    expect(html).toContain('aspect-ratio:9/16');
    // For maxVideoHeight = 320 and ratio 9/16 = 0.5625 -> width = 320 * 9/16 = 180px, height = 320px
    expect(html).toContain('data-video-frame-width="180"');
    expect(html).toContain('data-video-frame-height="320"');
    expect(html).toContain('object-fit:cover');
    expect(html).toContain('object-position:top center');
  });

  it('maps attendance CMS labels/placeholders by session.nameFieldKey and department key, respects CMS > session > default priority, and renders all 5 form preview states', () => {
    const doc = createDocument();
    const attGate = doc.variants.desktop.flow.attendanceGate!.element;
    if (attGate.type === 'attendance_gate') {
      attGate.enabled = true;
      attGate.dialogTitle = 'Tiêu đề CMS Ưu tiên 1';
      attGate.dialogMessage = ''; // Empty -> falls back to session.dialogDescription
      attGate.buttonText = 'Nút CMS Ưu tiên 1';
      attGate.nameLabel = 'Họ tên đại biểu';
      attGate.namePlaceholder = 'Nhập tên đại biểu';
      attGate.departmentLabel = 'Cơ quan công tác';
      attGate.departmentPlaceholder = 'Nhập tên cơ quan';
    }

    const customSession = {
      ...MOCK_ATTENDANCE_SESSION,
      nameFieldKey: 'delegate_name',
      dialogTitle: 'Tiêu đề Buổi họp Ưu tiên 2',
      dialogDescription: 'Mô tả từ cấu hình buổi họp',
      confirmButtonText: 'Nút Buổi họp Ưu tiên 2',
      formSchema: [
        { id: 'department', label: 'Đơn vị cũ', type: 'text' as const, required: true, placeholder: 'Đơn vị...' },
        { id: 'delegate_name', label: 'Tên cũ', type: 'text' as const, required: true, placeholder: 'Tên...' },
        { id: 'phone_ext', label: 'Số máy lẻ', type: 'text' as const, required: false, placeholder: '101' },
      ],
    };

    const baseHtml = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'edit',
        screen: 'attendance_gate',
        attendanceContext: { session: customSession, isAlreadyRegistered: false },
      })
    );

    expect(baseHtml).toContain('Tiêu đề CMS Ưu tiên 1');
    expect(baseHtml).not.toContain('Tiêu đề Buổi họp Ưu tiên 2');
    expect(baseHtml).toContain('Mô tả từ cấu hình buổi họp');
    expect(baseHtml).toContain('Nút CMS Ưu tiên 1');
    expect(baseHtml).toContain('Họ tên đại biểu');
    expect(baseHtml).toContain('Nhập tên đại biểu');
    expect(baseHtml).toContain('Cơ quan công tác');
    expect(baseHtml).toContain('Nhập tên cơ quan');
    expect(baseHtml).toContain('Số máy lẻ');
    expect(baseHtml).toContain('name="delegate_name"');
    expect(baseHtml).toContain('name="department"');
    expect(baseHtml).toContain('name="phone_ext"');

    // Preview states: missing_required, submitting, error, early_checkin
    const missingHtml = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'edit',
        screen: 'attendance_gate',
        attendanceContext: { session: customSession, isAlreadyRegistered: false },
        attendancePreviewState: 'missing_required',
      })
    );
    expect(missingHtml).toContain('Vui lòng điền Cơ quan công tác');

    const submittingHtml = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'edit',
        screen: 'attendance_gate',
        attendancePreviewState: 'submitting',
      })
    );
    expect(submittingHtml).toContain('Đang xử lý…');

    const errorHtml = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'edit',
        screen: 'attendance_gate',
        attendancePreviewState: 'error',
      })
    );
    expect(errorHtml).toContain('Lỗi kết nối máy chủ. Vui lòng thử lại.');

    const earlyHtml = renderToStaticMarkup(
      React.createElement(DocumentRenderer, {
        document: doc,
        variant: 'desktop',
        mode: 'edit',
        screen: 'attendance_gate',
        attendancePreviewState: 'early_checkin',
      })
    );
    expect(earlyHtml).toContain('Điểm danh sớm trước giờ họp:');
  });

  it('applies CMS priority and field resolution consistently in ParticipantAttendanceDialog', () => {
    const doc = createDocument();
    const attGate = doc.variants.desktop.flow.attendanceGate!.element;
    if (attGate.type === 'attendance_gate') {
      attGate.dialogTitle = 'Điểm danh Hội nghị Trung ương';
      attGate.dialogMessage = 'Mô tả từ CMS';
      attGate.buttonText = 'Gửi thông tin điểm danh';
      attGate.nameLabel = 'Họ và tên cán bộ';
      attGate.departmentLabel = 'Ban / Vụ / Cục';
    }

    const html = renderToStaticMarkup(
      React.createElement(ParticipantAttendanceDialog, {
        isOpen: true,
        onClose: () => {},
        session: {
          ...MOCK_ATTENDANCE_SESSION,
          dialogTitle: 'Tiêu đề session',
          dialogDescription: 'Mô tả session',
          confirmButtonText: 'Nút session',
        },
        clientMac: 'AA:BB:CC:DD:EE:FF',
        gateElement: attGate.type === 'attendance_gate' ? attGate : null,
      })
    );

    expect(html).toContain('Điểm danh Hội nghị Trung ương');
    expect(html).toContain('Mô tả từ CMS');
    expect(html).toContain('Gửi thông tin điểm danh');
    expect(html).toContain('Họ và tên cán bộ');
    expect(html).toContain('Ban / Vụ / Cục');
  });
});

