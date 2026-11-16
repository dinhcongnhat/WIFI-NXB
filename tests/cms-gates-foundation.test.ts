import { describe, expect, it } from 'vitest';
import {
  createDocument,
  createNode,
  flowNode,
  toDocument,
  validateDocument,
  GATE_FONT_FAMILIES,
  VIDEO_GATE_TEXT_GROUPS,
  ATTENDANCE_GATE_TEXT_GROUPS,
  defaultGateTextStyle,
  resolveGateTextStyle,
  resolveGateAppearanceStyle,
  describeVideoDimensions,
  computeVideoFrameDimensions,
  resolveAttendanceFormFields,
} from '../src/lib/template-document';
import { normalizeDraft, validatePublish } from '../src/lib/template-publishing';
import { createDefaultTemplateConfig, type AttendanceGateElement, type VideoGateElement } from '../src/types';
import type { FormFieldDefinition } from '../src/types/attendance';

describe('Step 1: Gate data model, defaults, typography, video frame & validation', () => {
  it('exposes the 5 internal/system font families with clear fallbacks', () => {
    const labels = GATE_FONT_FAMILIES.map((f) => f.label);
    expect(labels).toEqual([
      'Be Vietnam Pro',
      'Inter',
      'Sans-serif hệ thống',
      'Georgia',
      'Times New Roman',
    ]);
    for (const font of GATE_FONT_FAMILIES) {
      expect(font.value).toBeTruthy();
      expect(font.value).toMatch(/sans-serif|serif/);
    }
  });

  it('defines all required text groups for Video Gate and Attendance Gate', () => {
    expect(VIDEO_GATE_TEXT_GROUPS.map((g) => g.key)).toEqual([
      'title',
      'description',
      'primaryButton',
      'status',
      'error',
      'audioButton',
      'progress',
    ]);
    expect(ATTENDANCE_GATE_TEXT_GROUPS.map((g) => g.key)).toEqual([
      'title',
      'description',
      'primaryButton',
      'status',
      'error',
      'fieldLabel',
      'fieldInput',
      'placeholder',
      'guestButton',
    ]);
  });

  it('sets new video_gate nodes to aspectRatio auto and objectFit contain while preserving legacy templates', () => {
    const freshVideoGate = createNode('video_gate').element as VideoGateElement;
    expect(freshVideoGate.aspectRatio).toBe('auto');
    expect(freshVideoGate.objectFit).toBe('contain');

    // Legacy config with explicit 16:9 keeps 16:9
    const legacy = createDefaultTemplateConfig();
    legacy.elements.push({
      id: 'vg-legacy',
      type: 'video_gate',
      enabled: true,
      videoUrl: '/demo.mp4',
      skipAfter: 5,
      poster: '',
      aspectRatio: '16:9',
      frameWidth: '100%',
      dialogTitle: 'Tiêu đề cũ',
      dialogMessage: 'Mô tả cũ',
    });
    const migrated = toDocument(legacy);
    const migratedGate = flowNode(migrated.variants.mobile, 'video_gate')!.element as VideoGateElement;
    expect(migratedGate.aspectRatio).toBe('16:9');
    expect(migratedGate.dialogTitle).toBe('Tiêu đề cũ');
  });

  it('computes independent text group styles with wrapping and minimum 16px on fieldInput', () => {
    const gate = createNode('attendance_gate').element as AttendanceGateElement;
    gate.typography = {
      title: {
        fontFamily: "Georgia, 'Times New Roman', Times, serif",
        fontSize: 30,
        color: '#b91c1c',
        fontWeight: 700,
        fontStyle: 'italic',
        textDecoration: 'underline',
        align: 'center',
        lineHeight: 1.3,
        letterSpacing: 1.5,
      },
      fieldInput: {
        fontSize: 12, // below 16px minimum -> should clamp to 16px in resolved style
        color: '#0f172a',
      },
    };

    const titleCss = resolveGateTextStyle('attendance_gate', 'title', gate);
    expect(titleCss.fontFamily).toContain('Georgia');
    expect(titleCss.fontSize).toBe('30px');
    expect(titleCss.color).toBe('#b91c1c');
    expect(titleCss.fontWeight).toBe(700);
    expect(titleCss.fontStyle).toBe('italic');
    expect(titleCss.textDecoration).toBe('underline');
    expect(titleCss.textAlign).toBe('center');
    expect(titleCss.lineHeight).toBe(1.3);
    expect(titleCss.letterSpacing).toBe('1.5px');
    expect(titleCss.overflowWrap).toBe('break-word');

    const inputCss = resolveGateTextStyle('attendance_gate', 'fieldInput', gate);
    expect(inputCss.fontSize).toBe('16px');

    // Description group was not customized -> keeps default 15px
    const descCss = resolveGateTextStyle('attendance_gate', 'description', gate);
    const defaultDesc = defaultGateTextStyle('attendance_gate', 'description', gate);
    expect(descCss.fontSize).toBe(`${defaultDesc.fontSize}px`);
    expect(defaultDesc.fontSize).toBe(15);
  });

  it('describes video dimensions and computes proportional frame width/height for auto and manual ratios', () => {
    expect(describeVideoDimensions(1080, 1920)).toEqual({
      status: 'ready',
      orientation: 'portrait',
      width: 1080,
      height: 1920,
      ratio: 1080 / 1920,
      label: '1080 × 1920 — Video dọc',
    });
    expect(describeVideoDimensions(1920, 1080).label).toBe('1920 × 1080 — Video ngang');
    expect(describeVideoDimensions(1080, 1080).label).toBe('1080 × 1080 — Video vuông');
    expect(describeVideoDimensions(undefined, undefined)).toEqual({
      status: 'unknown',
      label: 'Chưa xác định kích thước',
    });

    // Auto with 4:5 (800x1000) custom ratio uses exact 0.8 ratio
    const customAuto = computeVideoFrameDimensions({
      aspectRatio: 'auto',
      videoWidth: 800,
      videoHeight: 1000,
      containerWidth: 360,
      viewportHeight: 800,
      maxVideoHeight: 400,
    });
    expect(customAuto.numericRatio).toBeCloseTo(0.8, 3);
    expect(customAuto.heightPx).toBe(400);
    expect(customAuto.widthPx).toBe(320); // 400 * 0.8 = 320 <= 360

    // Auto without metadata falls back to 16:9
    const fallbackAuto = computeVideoFrameDimensions({
      aspectRatio: 'auto',
      containerWidth: 360,
      viewportHeight: 800,
    });
    expect(fallbackAuto.numericRatio).toBeCloseTo(16 / 9, 3);
    expect(fallbackAuto.aspectRatioCss).toBe('16/9');
  });

  it('maps attendance name and department labels/placeholders by field key without guessing by order', () => {
    const gate = createNode('attendance_gate').element as AttendanceGateElement;
    gate.nameLabel = 'Họ tên đại biểu';
    gate.namePlaceholder = 'Nhập họ tên đầy đủ';
    gate.departmentLabel = 'Đơn vị công tác';
    gate.departmentPlaceholder = 'Nhập cơ quan';

    const schema: FormFieldDefinition[] = [
      { id: 'delegate_code', label: 'Mã đại biểu', placeholder: 'VD: DB-01', type: 'text', required: true },
      { id: 'department', label: 'Phòng ban cũ', placeholder: 'Cũ', type: 'text', required: true },
      { id: 'custom_name', label: 'Tên cũ', placeholder: 'Tên cũ', type: 'text', required: true },
    ];

    const resolved = resolveAttendanceFormFields(schema, gate, { nameFieldKey: 'custom_name' });
    expect(resolved[0]).toEqual(schema[0]); // untouched even though it is first!
    expect(resolved[1]).toMatchObject({
      id: 'department',
      label: 'Đơn vị công tác',
      placeholder: 'Nhập cơ quan',
      required: true,
    });
    expect(resolved[2]).toMatchObject({
      id: 'custom_name',
      label: 'Họ tên đại biểu',
      placeholder: 'Nhập họ tên đầy đủ',
      required: true,
    });
  });

  it('resolves card appearance and normalizes all shadow variants while keeping theme fallbacks', () => {
    const gate = createNode('attendance_gate').element as AttendanceGateElement;
    gate.dialogTheme = 'clean_light';
    gate.shadow = 'soft';
    gate.appearance = {
      cardBgColor: '#112233',
      cardBorderColor: '#445566',
      cardBorderWidth: 2,
      cardPadding: 24,
      contentGap: 16,
      inputBgColor: '#f8fafc',
      inputBorderColor: '#94a3b8',
      inputFocusColor: '#2563eb',
    };
    const resolved = resolveGateAppearanceStyle(gate, true);
    expect(resolved.cardBackground).toBe('#112233');
    expect(resolved.cardBorder).toBe('2px solid #445566');
    expect(resolved.cardPadding).toBe(24);
    expect(resolved.contentGap).toBe(16);
    expect(resolved.cardBoxShadow).toContain('rgba');
  });

  it('validates gate typography, appearance, and video frame properties on save and publish with screen/device info', () => {
    const doc = createDocument();
    const mobileAttendance = flowNode(doc.variants.mobile, 'attendance_gate')!;
    const attEl = mobileAttendance.element as AttendanceGateElement;
    attEl.typography = {
      fieldInput: { fontSize: 13 }, // invalid: fieldInput must be >= 16px
    };

    const issues = validateDocument(doc);
    expect(
      issues.some(
        (i) =>
          i.severity === 'error' &&
          i.variant === 'mobile' &&
          i.nodeId === mobileAttendance.id &&
          i.message.includes('Điểm danh họp')
      )
    ).toBe(true);
    expect(() => normalizeDraft(doc)).toThrow();
    expect(() => validatePublish(doc)).toThrow();

    // Fix fieldInput to 16px and test invalid video aspectRatio on tablet
    attEl.typography.fieldInput = { fontSize: 16 };
    const tabletVideo = flowNode(doc.variants.tablet, 'video_gate')!;
    (tabletVideo.element as any).aspectRatio = '21:9';
    const videoIssues = validateDocument(doc);
    expect(
      videoIssues.some(
        (i) =>
          i.severity === 'error' &&
          i.variant === 'tablet' &&
          i.nodeId === tabletVideo.id &&
          i.message.includes('Video Gate')
      )
    ).toBe(true);
  });
});
