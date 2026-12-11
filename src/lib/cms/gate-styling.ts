import type React from 'react';
import type {
  AttendanceGateElement,
  AttendanceGateTextGroup,
  GateFontWeight,
  GateTextAlign,
  GateTextStyle,
  ShadowSize,
  VideoGateAspectRatio,
  VideoGateElement,
  VideoGateObjectFit,
  VideoGateTextGroup,
} from '@/types';
import type { FormFieldDefinition } from '@/types/attendance';
/** Stored template values are untyped JSON; only strings are trimmed (F-5bc62b9947). */
const gateText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export type EditableGateScreen = 'video_gate' | 'attendance_gate';
export type AnyGateTextGroup = VideoGateTextGroup | AttendanceGateTextGroup;

export interface GateTextGroupMeta<K extends string = AnyGateTextGroup> {
  key: K;
  label: string;
  minFontSize: number;
  maxFontSize: number;
  defaultFontSize: number;
  defaultWeight: GateFontWeight;
  defaultAlign: GateTextAlign;
  defaultLineHeight: number;
}

export const GATE_FONT_FAMILIES: { label: string; value: string; sample: string }[] = [
  {
    label: 'Be Vietnam Pro',
    value: "'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    sample: 'Aa Tiếng Việt chuẩn',
  },
  {
    label: 'Inter',
    value: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    sample: 'Aa Hiện đại, rõ nét',
  },
  {
    label: 'Sans-serif hệ thống',
    value: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    sample: 'Aa Mặc định thiết bị',
  },
  {
    label: 'Georgia',
    value: "Georgia, 'Times New Roman', Times, serif",
    sample: 'Aa Trang trọng, cổ điển',
  },
  {
    label: 'Times New Roman',
    value: "'Times New Roman', Times, Georgia, serif",
    sample: 'Aa Văn bản chuẩn mực',
  },
];

export const DEFAULT_GATE_FONT_FAMILY = GATE_FONT_FAMILIES[0].value;

const COMMON_GROUPS: GateTextGroupMeta<
  'title' | 'description' | 'primaryButton' | 'status' | 'error'
>[] = [
  {
    key: 'title',
    label: 'Tiêu đề',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 23,
    defaultWeight: 700,
    defaultAlign: 'left',
    defaultLineHeight: 1.4,
  },
  {
    key: 'description',
    label: 'Mô tả',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 15,
    defaultWeight: 400,
    defaultAlign: 'left',
    defaultLineHeight: 1.65,
  },
  {
    key: 'primaryButton',
    label: 'Nút chính',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 15,
    defaultWeight: 600,
    defaultAlign: 'center',
    defaultLineHeight: 1.5,
  },
  {
    key: 'status',
    label: 'Hướng dẫn / trạng thái',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 13,
    defaultWeight: 500,
    defaultAlign: 'left',
    defaultLineHeight: 1.5,
  },
  {
    key: 'error',
    label: 'Lỗi',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 14,
    defaultWeight: 500,
    defaultAlign: 'left',
    defaultLineHeight: 1.5,
  },
];

export const VIDEO_GATE_TEXT_GROUPS: GateTextGroupMeta<VideoGateTextGroup>[] = [
  ...COMMON_GROUPS,
  {
    key: 'audioButton',
    label: 'Nút âm thanh',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 15,
    defaultWeight: 600,
    defaultAlign: 'center',
    defaultLineHeight: 1.5,
  },
  {
    key: 'progress',
    label: 'Thông tin tiến trình',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 12,
    defaultWeight: 500,
    defaultAlign: 'left',
    defaultLineHeight: 1.4,
  },
];

export const ATTENDANCE_GATE_TEXT_GROUPS: GateTextGroupMeta<AttendanceGateTextGroup>[] = [
  ...COMMON_GROUPS,
  {
    key: 'fieldLabel',
    label: 'Nhãn trường',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 14,
    defaultWeight: 500,
    defaultAlign: 'left',
    defaultLineHeight: 1.5,
  },
  {
    key: 'fieldInput',
    label: 'Nội dung ô nhập',
    minFontSize: 16,
    maxFontSize: 72,
    defaultFontSize: 16,
    defaultWeight: 400,
    defaultAlign: 'left',
    defaultLineHeight: 1.5,
  },
  {
    key: 'placeholder',
    label: 'Placeholder',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 16,
    defaultWeight: 400,
    defaultAlign: 'left',
    defaultLineHeight: 1.5,
  },
  {
    key: 'guestButton',
    label: 'Nút khách mời',
    minFontSize: 12,
    maxFontSize: 72,
    defaultFontSize: 15,
    defaultWeight: 600,
    defaultAlign: 'center',
    defaultLineHeight: 1.5,
  },
];

export const VIDEO_ASPECT_RATIO_OPTIONS: { value: VideoGateAspectRatio; label: string }[] = [
  { value: 'auto', label: 'Tự động (Theo tỉ lệ gốc)' },
  { value: '16:9', label: '16:9 (Ngang)' },
  { value: '9:16', label: '9:16 (Dọc)' },
  { value: '1:1', label: '1:1 (Vuông)' },
  { value: '4:3', label: '4:3 (Tiêu chuẩn)' },
];

export const VIDEO_OBJECT_FIT_OPTIONS: { value: VideoGateObjectFit; label: string }[] = [
  { value: 'contain', label: 'Vừa khung (contain)' },
  { value: 'cover', label: 'Phủ kín, có cắt (cover)' },
];

export const VIDEO_OBJECT_POSITION_OPTIONS: { value: string; label: string }[] = [
  { value: 'center center', label: 'Giữa khung (Center)' },
  { value: 'top center', label: 'Trên giữa (Top)' },
  { value: 'bottom center', label: 'Dưới giữa (Bottom)' },
  { value: 'center left', label: 'Trái giữa (Left)' },
  { value: 'center right', label: 'Phải giữa (Right)' },
];

export function getGateThemeDefaults(theme?: 'luxury_gold' | 'cinematic_dark' | 'glass_neon' | 'clean_light') {
  switch (theme) {
    case 'luxury_gold':
      return {
        cardBg: 'linear-gradient(155deg, #091322 0%, #0e1e35 45%, #07101c 100%)',
        cardBorder: '1.5px solid rgba(212, 175, 55, 0.75)',
        cardBorderColor: 'rgba(212, 175, 55, 0.75)',
        cardBorderWidth: 1.5,
        cardBoxShadow: '0 25px 65px -10px rgba(0, 0, 0, 0.95), 0 0 40px -5px rgba(212, 175, 55, 0.4)',
        titleColor: '#ffffff',
        messageColor: '#e2e8f0',
        statusColor: '#fde68a',
        statusBg: 'rgba(245, 158, 11, 0.16)',
        statusBorder: '1px solid rgba(245, 158, 11, 0.4)',
        errorColor: '#9f1239',
        errorBg: '#fff1f2',
        buttonBg: '#23556a',
        buttonColor: '#ffffff',
        inputBgColor: '#ffffff',
        inputBorderColor: '#cbd5e1',
        inputFocusColor: '#d97706',
        inputTextColor: '#0f172a',
        placeholderColor: '#64748b',
        isDark: true,
      };
    case 'cinematic_dark':
      return {
        cardBg: 'linear-gradient(150deg, #0f172a 0%, #1e293b 100%)',
        cardBorder: '1px solid rgba(255, 255, 255, 0.15)',
        cardBorderColor: 'rgba(255, 255, 255, 0.15)',
        cardBorderWidth: 1,
        cardBoxShadow: '0 30px 75px -10px rgba(0, 0, 0, 0.95), 0 0 40px rgba(37, 99, 235, 0.3)',
        titleColor: '#ffffff',
        messageColor: '#94a3b8',
        statusColor: '#fde68a',
        statusBg: 'rgba(245, 158, 11, 0.16)',
        statusBorder: '1px solid rgba(245, 158, 11, 0.4)',
        errorColor: '#9f1239',
        errorBg: '#fff1f2',
        buttonBg: '#23556a',
        buttonColor: '#ffffff',
        inputBgColor: '#ffffff',
        inputBorderColor: '#cbd5e1',
        inputFocusColor: '#2563eb',
        inputTextColor: '#0f172a',
        placeholderColor: '#64748b',
        isDark: true,
      };
    case 'glass_neon':
      return {
        cardBg: 'rgba(15, 23, 42, 0.85)',
        cardBorder: '1px solid rgba(56, 189, 248, 0.5)',
        cardBorderColor: 'rgba(56, 189, 248, 0.5)',
        cardBorderWidth: 1,
        cardBoxShadow: '0 25px 65px -10px rgba(0, 0, 0, 0.85), 0 0 35px rgba(56, 189, 248, 0.35)',
        titleColor: '#ffffff',
        messageColor: '#e2e8f0',
        statusColor: '#fde68a',
        statusBg: 'rgba(245, 158, 11, 0.16)',
        statusBorder: '1px solid rgba(245, 158, 11, 0.4)',
        errorColor: '#9f1239',
        errorBg: '#fff1f2',
        buttonBg: '#23556a',
        buttonColor: '#ffffff',
        inputBgColor: '#ffffff',
        inputBorderColor: '#cbd5e1',
        inputFocusColor: '#0284c7',
        inputTextColor: '#0f172a',
        placeholderColor: '#64748b',
        isDark: true,
      };
    case 'clean_light':
    default:
      return {
        cardBg: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
        cardBorder: '1px solid #e2e8f0',
        cardBorderColor: '#e2e8f0',
        cardBorderWidth: 1,
        cardBoxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25), 0 4px 12px rgba(0,0,0,0.05)',
        titleColor: '#0f172a',
        messageColor: '#64748b',
        statusColor: '#92400e',
        statusBg: '#fffbeb',
        statusBorder: '1px solid #fde68a',
        errorColor: '#9f1239',
        errorBg: '#fff1f2',
        buttonBg: '#23556a',
        buttonColor: '#ffffff',
        inputBgColor: '#ffffff',
        inputBorderColor: '#cbd5e1',
        inputFocusColor: '#2563eb',
        inputTextColor: '#0f172a',
        placeholderColor: '#64748b',
        isDark: false,
      };
  }
}

export function getGateTextGroups(screen: EditableGateScreen): GateTextGroupMeta[] {
  return screen === 'video_gate' ? VIDEO_GATE_TEXT_GROUPS : ATTENDANCE_GATE_TEXT_GROUPS;
}

export function getGateTextGroupMeta(
  screen: EditableGateScreen,
  group: AnyGateTextGroup
): GateTextGroupMeta {
  const list = getGateTextGroups(screen);
  return (
    list.find((item) => item.key === group) || {
      key: group,
      label: group,
      minFontSize: group === 'fieldInput' ? 16 : 12,
      maxFontSize: 72,
      defaultFontSize: group === 'fieldInput' ? 16 : 15,
      defaultWeight: 400,
      defaultAlign: 'left',
      defaultLineHeight: 1.5,
    }
  );
}

export function parsePxNumber(val: number | string | undefined, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = parseFloat(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function defaultGateTextStyle(
  screen: EditableGateScreen,
  group: AnyGateTextGroup,
  element?: VideoGateElement | AttendanceGateElement
): Required<
  Pick<
    GateTextStyle,
    | 'fontFamily'
    | 'fontSize'
    | 'color'
    | 'fontWeight'
    | 'fontStyle'
    | 'textDecoration'
    | 'align'
    | 'lineHeight'
    | 'letterSpacing'
  >
> {
  const meta = getGateTextGroupMeta(screen, group);
  const theme = getGateThemeDefaults(element?.dialogTheme);

  let defaultColor = theme.messageColor;
  if (group === 'title') defaultColor = theme.titleColor;
  else if (group === 'primaryButton') defaultColor = element?.buttonTextColor || theme.buttonColor;
  else if (group === 'status') defaultColor = screen === 'attendance_gate' ? theme.statusColor : theme.messageColor;
  else if (group === 'error') defaultColor = theme.errorColor;
  else if (group === 'fieldLabel') defaultColor = theme.messageColor;
  else if (group === 'fieldInput') defaultColor = theme.inputTextColor;
  else if (group === 'placeholder') defaultColor = theme.placeholderColor;
  else if (group === 'guestButton' || group === 'audioButton' || group === 'progress') {
    defaultColor = theme.messageColor;
  }

  return {
    fontFamily: DEFAULT_GATE_FONT_FAMILY,
    fontSize: meta.defaultFontSize,
    color: defaultColor,
    fontWeight: meta.defaultWeight,
    fontStyle: 'normal',
    textDecoration: 'none',
    align: meta.defaultAlign,
    lineHeight: meta.defaultLineHeight,
    letterSpacing: 0,
  };
}

export function resolveGateTextStyle(
  screen: EditableGateScreen,
  group: AnyGateTextGroup,
  element?: VideoGateElement | AttendanceGateElement
): React.CSSProperties {
  const meta = getGateTextGroupMeta(screen, group);
  const defaults = defaultGateTextStyle(screen, group, element);
  const custom = (element?.typography as Record<string, GateTextStyle | undefined> | undefined)?.[
    group
  ];

  const rawSize = parsePxNumber(custom?.fontSize, Number(defaults.fontSize));
  const clampedSize = Math.min(meta.maxFontSize, Math.max(meta.minFontSize, Math.round(rawSize)));

  const rawWeight = custom?.fontWeight ?? defaults.fontWeight;
  const weightNum = Number(rawWeight);
  const fontWeight = [400, 500, 600, 700].includes(weightNum) ? weightNum : Number(defaults.fontWeight);

  const fontStyle = custom?.fontStyle === 'italic' ? 'italic' : 'normal';
  const textDecoration = custom?.textDecoration === 'underline' ? 'underline' : 'none';
  const align: GateTextAlign =
    custom?.align === 'left' || custom?.align === 'center' || custom?.align === 'right'
      ? custom.align
      : defaults.align;

  const rawLineHeight = custom?.lineHeight !== undefined ? Number(custom.lineHeight) : Number(defaults.lineHeight);
  const lineHeight = Number.isFinite(rawLineHeight) && rawLineHeight > 0 ? rawLineHeight : defaults.lineHeight;

  let letterSpacingCss: string | undefined;
  if (custom?.letterSpacing !== undefined) {
    if (typeof custom.letterSpacing === 'number' && Number.isFinite(custom.letterSpacing)) {
      letterSpacingCss = `${custom.letterSpacing}px`;
    } else if (typeof custom.letterSpacing === 'string' && custom.letterSpacing.trim()) {
      const trimmed = custom.letterSpacing.trim();
      letterSpacingCss = /^-?\d+(\.\d+)?$/.test(trimmed) ? `${trimmed}px` : trimmed;
    }
  } else {
    letterSpacingCss = '0px';
  }

  return {
    fontFamily: custom?.fontFamily?.trim() || defaults.fontFamily,
    fontSize: `${clampedSize}px`,
    color: custom?.color?.trim() || defaults.color,
    fontWeight,
    fontStyle,
    textDecoration,
    textAlign: align,
    lineHeight,
    letterSpacing: letterSpacingCss,
    overflowWrap: 'break-word',
    wordBreak: 'break-word',
    whiteSpace: 'normal',
  };
}

export function resolveGateShadow(shadow?: ShadowSize, themeDefaultShadow?: string): string {
  if (!shadow) return themeDefaultShadow || 'none';
  switch (shadow) {
    case 'none':
      return 'none';
    case 'sm':
    case 'soft':
      return '0 6px 18px -4px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08)';
    case 'md':
    case 'medium':
      return '0 14px 32px -6px rgba(15, 23, 42, 0.28), 0 4px 12px rgba(15, 23, 42, 0.12)';
    case 'lg':
    case 'strong':
    case 'xl':
      return '0 25px 55px -10px rgba(0, 0, 0, 0.55), 0 10px 24px -6px rgba(0, 0, 0, 0.3)';
    case 'glow':
      return themeDefaultShadow || '0 25px 65px -10px rgba(0, 0, 0, 0.85), 0 0 38px rgba(59, 130, 246, 0.45)';
    default:
      return themeDefaultShadow || 'none';
  }
}

export function resolveGateOverlayBlur(overlayBlur?: string): string | undefined {
  if (typeof overlayBlur !== 'string' || !overlayBlur || overlayBlur === 'none' || overlayBlur === 'blur(0px)' || overlayBlur === '0px') {
    return undefined;
  }
  const trimmed = overlayBlur.trim();
  if (trimmed.startsWith('blur(')) return trimmed;
  const num = parseFloat(trimmed);
  if (Number.isFinite(num) && num > 0) return `blur(${num}px)`;
  return undefined;
}

export function resolveGateAppearanceStyle(
  element: VideoGateElement | AttendanceGateElement,
  isDesktop = false
) {
  const theme = getGateThemeDefaults(element.dialogTheme);
  const app = element.appearance || {};

  const cardBackground = app.cardBgColor?.trim() || theme.cardBg;
  const hasCustomBorderColor = !!app.cardBorderColor?.trim();
  const hasCustomBorderWidth = app.cardBorderWidth !== undefined && Number.isFinite(app.cardBorderWidth);

  let cardBorder = theme.cardBorder;
  if (hasCustomBorderColor || hasCustomBorderWidth) {
    const bw = hasCustomBorderWidth ? Math.max(0, Number(app.cardBorderWidth)) : theme.cardBorderWidth;
    const bc = app.cardBorderColor?.trim() || theme.cardBorderColor;
    cardBorder = bw === 0 ? 'none' : `${bw}px solid ${bc}`;
  }

  const cardPadding =
    app.cardPadding !== undefined && Number.isFinite(app.cardPadding)
      ? Math.max(0, Number(app.cardPadding))
      : isDesktop
      ? 28
      : 18;

  const contentGap =
    app.contentGap !== undefined && Number.isFinite(app.contentGap)
      ? Math.max(0, Number(app.contentGap))
      : 14;

  const borderRadius = element.borderRadius || '20px';
  const cardBoxShadow = resolveGateShadow(element.shadow, theme.cardBoxShadow);
  const backdropBlurCss = resolveGateOverlayBlur(element.overlayBlur);

  const primaryButtonBg = gateText(element.buttonBgColor) || theme.buttonBg;
  const primaryButtonColor =
    element.typography?.primaryButton?.color?.trim() ||
    gateText(element.buttonTextColor) ||
    theme.buttonColor;

  const inputBgColor = app.inputBgColor?.trim() || theme.inputBgColor;
  const inputBorderColor = app.inputBorderColor?.trim() || theme.inputBorderColor;
  const inputFocusColor = app.inputFocusColor?.trim() || theme.inputFocusColor;

  return {
    theme,
    cardBackground,
    cardBorder,
    cardPadding,
    contentGap,
    borderRadius,
    cardBoxShadow,
    backdropBlurCss,
    primaryButtonBg,
    primaryButtonColor,
    inputBgColor,
    inputBorderColor,
    inputFocusColor,
  };
}

export function resetGateTextGroup(
  element: VideoGateElement | AttendanceGateElement,
  group: AnyGateTextGroup
) {
  if (!element.typography) return;
  delete (element.typography as Record<string, unknown>)[group];
  if (Object.keys(element.typography).length === 0) {
    delete element.typography;
  }
}

export function resetGateThemeOverrides(element: VideoGateElement | AttendanceGateElement) {
  delete element.appearance;
  delete element.buttonBgColor;
  delete element.buttonTextColor;
  delete element.shadow;
  delete element.overlayBlur;
  delete element.borderRadius;
  if (element.typography) {
    for (const style of Object.values(element.typography)) {
      if (style && typeof style === 'object') {
        delete style.color;
      }
    }
    for (const [k, style] of Object.entries(element.typography)) {
      if (!style || Object.keys(style).length === 0) {
        delete (element.typography as Record<string, unknown>)[k];
      }
    }
    if (Object.keys(element.typography).length === 0) {
      delete element.typography;
    }
  }
}

export interface VideoDimensionDescriptor {
  status: 'ready' | 'unknown';
  orientation?: 'portrait' | 'landscape' | 'square';
  width?: number;
  height?: number;
  ratio?: number;
  label: string;
}

export function describeVideoDimensions(
  width?: number | null,
  height?: number | null
): VideoDimensionDescriptor {
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return {
      status: 'unknown',
      label: 'Chưa xác định kích thước',
    };
  }
  const w = Math.round(width);
  const h = Math.round(height);
  const ratio = w / h;
  const orientation: 'portrait' | 'landscape' | 'square' =
    Math.abs(w - h) <= 1 ? 'square' : h > w ? 'portrait' : 'landscape';
  const orientationLabel =
    orientation === 'portrait'
      ? 'Video dọc'
      : orientation === 'square'
      ? 'Video vuông'
      : 'Video ngang';

  return {
    status: 'ready',
    orientation,
    width: w,
    height: h,
    ratio,
    label: `${w} × ${h} — ${orientationLabel}`,
  };
}

export interface VideoFrameDimensionResult {
  numericRatio: number;
  aspectRatioCss: string;
  objectFit: VideoGateObjectFit;
  objectPosition: string;
  maxHeightPx: number;
  widthPx?: number;
  heightPx?: number;
  containerStyle: React.CSSProperties;
  videoStyle: React.CSSProperties;
}

export function computeVideoFrameDimensions(options: {
  aspectRatio?: VideoGateAspectRatio;
  videoWidth?: number | null;
  videoHeight?: number | null;
  objectFit?: VideoGateObjectFit;
  objectPosition?: string;
  frameWidth?: string;
  frameWidthDesktop?: string;
  maxVideoHeight?: number | string;
  isDesktop?: boolean;
  containerWidth?: number;
  viewportHeight?: number;
}): VideoFrameDimensionResult {
  const mode = options.aspectRatio || 'auto';
  const meta = describeVideoDimensions(options.videoWidth, options.videoHeight);

  let numericRatio = 16 / 9;
  let aspectRatioCss = '16/9';

  if (mode === '9:16') {
    numericRatio = 9 / 16;
    aspectRatioCss = '9/16';
  } else if (mode === '1:1') {
    numericRatio = 1;
    aspectRatioCss = '1/1';
  } else if (mode === '4:3') {
    numericRatio = 4 / 3;
    aspectRatioCss = '4/3';
  } else if (mode === '16:9') {
    numericRatio = 16 / 9;
    aspectRatioCss = '16/9';
  } else {
    // 'auto' uses exact native ratio when metadata is ready, otherwise 16:9 fallback
    if (meta.status === 'ready' && meta.width && meta.height && meta.ratio) {
      numericRatio = meta.ratio;
      aspectRatioCss = `${meta.width}/${meta.height}`;
    } else {
      numericRatio = 16 / 9;
      aspectRatioCss = '16/9';
    }
  }

  const configuredMaxH = Math.max(
    120,
    Math.min(1200, Math.round(parsePxNumber(options.maxVideoHeight, 440)))
  );
  const viewportMaxH =
    typeof options.viewportHeight === 'number' &&
    Number.isFinite(options.viewportHeight) &&
    options.viewportHeight > 0
      ? Math.max(140, Math.round(options.viewportHeight * 0.55))
      : undefined;
  const effectiveMaxH = viewportMaxH ? Math.min(configuredMaxH, viewportMaxH) : configuredMaxH;

  const rawFrameWidth =
    gateText(options.isDesktop
      ? gateText(options.frameWidthDesktop) || options.frameWidth
      : options.frameWidth) || '100%';

  let widthPx: number | undefined;
  let heightPx: number | undefined;
  if (
    typeof options.containerWidth === 'number' &&
    Number.isFinite(options.containerWidth) &&
    options.containerWidth > 0
  ) {
    let targetW = options.containerWidth;
    if (rawFrameWidth.endsWith('%')) {
      const pct = parseFloat(rawFrameWidth);
      if (Number.isFinite(pct) && pct > 0) targetW = (options.containerWidth * Math.min(100, pct)) / 100;
    } else if (rawFrameWidth.endsWith('px')) {
      const px = parseFloat(rawFrameWidth);
      if (Number.isFinite(px) && px > 0) targetW = Math.min(options.containerWidth, px);
    }
    const maxWFromHeight = effectiveMaxH * numericRatio;
    widthPx = Math.max(1, Math.round(Math.min(targetW, maxWFromHeight)));
    heightPx = Math.max(1, Math.round(widthPx / numericRatio));
  }

  const maxWidthByHeightPx = Math.round(effectiveMaxH * numericRatio * 100) / 100;
  const vhWidthCoeff = Math.round(55 * numericRatio * 10000) / 10000;
  const objectFit: VideoGateObjectFit = options.objectFit === 'cover' ? 'cover' : 'contain';
  const objectPosition = options.objectPosition?.trim() || 'center center';

  const cssWidth =
    widthPx !== undefined
      ? `${widthPx}px`
      : mode === '9:16' && rawFrameWidth === '100%' && options.maxVideoHeight === undefined
      ? 'min(100%, 240px, 30.9375vh)'
      : `min(100%, ${rawFrameWidth}, ${maxWidthByHeightPx}px, ${vhWidthCoeff}vh)`;

  const containerStyle: React.CSSProperties = {
    margin: '0 auto',
    width: cssWidth,
    maxWidth: `min(100%, ${maxWidthByHeightPx}px, ${vhWidthCoeff}vh)`,
    height: heightPx !== undefined ? `${heightPx}px` : undefined,
    aspectRatio: aspectRatioCss,
    maxHeight: `min(${effectiveMaxH}px, 55vh)`,
    background: '#000',
    borderRadius: 12,
    overflow: 'hidden',
  };

  const videoStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit,
    objectPosition,
    display: 'block',
  };

  return {
    numericRatio,
    aspectRatioCss,
    objectFit,
    objectPosition,
    maxHeightPx: effectiveMaxH,
    widthPx,
    heightPx,
    containerStyle,
    videoStyle,
  };
}

export function resolveAttendanceFormFields(
  fields: FormFieldDefinition[],
  element?: AttendanceGateElement | null,
  session?: { nameFieldKey?: string } | null
): FormFieldDefinition[] {
  if (!element) return fields;
  const nameKey = session?.nameFieldKey || 'fullname';
  const nameLabel = gateText(element.nameLabel);
  const namePlaceholder = gateText(element.namePlaceholder);
  const departmentLabel = gateText(element.departmentLabel);
  const departmentPlaceholder = gateText(element.departmentPlaceholder);

  return fields.map((field) => {
    if (field.id === nameKey) {
      return {
        ...field,
        label: nameLabel || field.label,
        placeholder: namePlaceholder || field.placeholder,
      };
    }
    if (field.id === 'department') {
      return {
        ...field,
        label: departmentLabel || field.label,
        placeholder: departmentPlaceholder || field.placeholder,
      };
    }
    return { ...field };
  });
}

const VALID_SHADOWS = new Set<string>([
  'none',
  'sm',
  'soft',
  'md',
  'medium',
  'lg',
  'strong',
  'xl',
  'glow',
]);
const VALID_VIDEO_RATIOS = new Set<string>(['auto', '16:9', '9:16', '1:1', '4:3']);
const VALID_OBJECT_FITS = new Set<string>(['contain', 'cover']);
const VALID_WEIGHTS = new Set<string>(['400', '500', '600', '700']);
const VALID_ALIGNS = new Set<string>(['left', 'center', 'right']);
const VALID_FONT_STYLES = new Set<string>(['normal', 'italic']);
const VALID_DECORATIONS = new Set<string>(['none', 'underline']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
const GATE_STRING_FIELDS = ['frameWidth', 'frameWidthDesktop', 'overlayBlur', 'buttonBgColor', 'buttonTextColor', 'nameLabel', 'namePlaceholder', 'departmentLabel', 'departmentPlaceholder'] as const;

export function validateGateElementConfig(
  element: Record<string, unknown>,
  screenLabel: string,
  deviceLabel: string
): string[] {
  const errors: string[] = [];
  const screen = element.type as EditableGateScreen;
  if (screen !== 'video_gate' && screen !== 'attendance_gate') return errors;

  const prefix = `${screenLabel} (${deviceLabel})`;

  // Renderers call string methods on these: a number or object would crash the guest page (F-5bc62b9947).
  for (const field of GATE_STRING_FIELDS) {
    if (element[field] !== undefined && typeof element[field] !== 'string') errors.push(`${prefix}: trường ${field} phải là chuỗi.`);
  }

  if (element.shadow !== undefined && (typeof element.shadow !== 'string' || !VALID_SHADOWS.has(element.shadow))) {
    errors.push(`${prefix}: giá trị shadow không hợp lệ.`);
  }

  if (screen === 'video_gate') {
    if (
      element.aspectRatio !== undefined &&
      (typeof element.aspectRatio !== 'string' || !VALID_VIDEO_RATIOS.has(element.aspectRatio))
    ) {
      errors.push(`${prefix}: tỉ lệ khung hình video không hợp lệ.`);
    }
    if (
      element.objectFit !== undefined &&
      (typeof element.objectFit !== 'string' || !VALID_OBJECT_FITS.has(element.objectFit))
    ) {
      errors.push(`${prefix}: chế độ hiển thị video (objectFit) không hợp lệ.`);
    }
    if (element.objectPosition !== undefined && (typeof element.objectPosition !== 'string' || !element.objectPosition.trim())) {
      errors.push(`${prefix}: vị trí căn khung video (objectPosition) không hợp lệ.`);
    }
    if (element.maxVideoHeight !== undefined) {
      const maxH = parsePxNumber(element.maxVideoHeight as number | string, NaN);
      if (!Number.isFinite(maxH) || maxH < 120 || maxH > 1200) {
        errors.push(`${prefix}: giới hạn chiều cao video phải trong khoảng 120–1200px.`);
      }
    }
  }

  if (element.typography !== undefined) {
    if (!isPlainObject(element.typography)) {
      errors.push(`${prefix}: cấu hình typography không hợp lệ.`);
    } else {
      const allowedGroups = new Set(getGateTextGroups(screen).map((g) => g.key as string));
      for (const [groupKey, rawStyle] of Object.entries(element.typography)) {
        if (!allowedGroups.has(groupKey)) {
          errors.push(`${prefix}: nhóm chữ "${groupKey}" không hợp lệ.`);
          continue;
        }
        if (rawStyle === undefined) continue;
        if (!isPlainObject(rawStyle)) {
          errors.push(`${prefix}: cấu hình nhóm chữ "${groupKey}" không hợp lệ.`);
          continue;
        }
        const meta = getGateTextGroupMeta(screen, groupKey as AnyGateTextGroup);
        if (rawStyle.fontSize !== undefined) {
          const size = parsePxNumber(rawStyle.fontSize as number | string, NaN);
          if (!Number.isFinite(size) || size < meta.minFontSize || size > meta.maxFontSize) {
            errors.push(
              `${prefix}: cỡ chữ nhóm "${meta.label}" phải từ ${meta.minFontSize}px đến ${meta.maxFontSize}px.`
            );
          }
        }
        if (rawStyle.fontWeight !== undefined && !VALID_WEIGHTS.has(String(rawStyle.fontWeight))) {
          errors.push(`${prefix}: độ đậm chữ nhóm "${meta.label}" phải thuộc 400, 500, 600, 700.`);
        }
        if (rawStyle.fontStyle !== undefined && !VALID_FONT_STYLES.has(String(rawStyle.fontStyle))) {
          errors.push(`${prefix}: kiểu chữ nhóm "${meta.label}" không hợp lệ.`);
        }
        if (rawStyle.textDecoration !== undefined && !VALID_DECORATIONS.has(String(rawStyle.textDecoration))) {
          errors.push(`${prefix}: gạch chân nhóm "${meta.label}" không hợp lệ.`);
        }
        if (rawStyle.align !== undefined && !VALID_ALIGNS.has(String(rawStyle.align))) {
          errors.push(`${prefix}: căn lề nhóm "${meta.label}" không hợp lệ.`);
        }
        if (rawStyle.lineHeight !== undefined) {
          const lh = Number(rawStyle.lineHeight);
          if (!Number.isFinite(lh) || lh < 0.8 || lh > 3) {
            errors.push(`${prefix}: giãn dòng nhóm "${meta.label}" phải trong khoảng 0.8–3.`);
          }
        }
        if (rawStyle.letterSpacing !== undefined) {
          const ls = parsePxNumber(rawStyle.letterSpacing as number | string, NaN);
          if (!Number.isFinite(ls) || ls < -5 || ls > 20) {
            errors.push(`${prefix}: giãn chữ nhóm "${meta.label}" phải trong khoảng -5px đến 20px.`);
          }
        }
        if (rawStyle.color !== undefined && (typeof rawStyle.color !== 'string' || !rawStyle.color.trim())) {
          errors.push(`${prefix}: màu chữ nhóm "${meta.label}" không hợp lệ.`);
        }
        if (rawStyle.fontFamily !== undefined && (typeof rawStyle.fontFamily !== 'string' || !rawStyle.fontFamily.trim())) {
          errors.push(`${prefix}: font chữ nhóm "${meta.label}" không hợp lệ.`);
        }
      }
    }
  }

  if (element.appearance !== undefined) {
    if (!isPlainObject(element.appearance)) {
      errors.push(`${prefix}: cấu hình khung và màu sắc (appearance) không hợp lệ.`);
    } else {
      const app = element.appearance;
      if (app.cardBorderWidth !== undefined) {
        const bw = Number(app.cardBorderWidth);
        if (typeof app.cardBorderWidth !== 'number' || !Number.isFinite(bw) || bw < 0 || bw > 24) {
          errors.push(`${prefix}: độ dày viền thẻ phải trong khoảng 0–24px.`);
        }
      }
      if (app.cardPadding !== undefined) {
        const pad = Number(app.cardPadding);
        if (typeof app.cardPadding !== 'number' || !Number.isFinite(pad) || pad < 0 || pad > 96) {
          errors.push(`${prefix}: khoảng đệm thẻ phải trong khoảng 0–96px.`);
        }
      }
      if (app.contentGap !== undefined) {
        const gap = Number(app.contentGap);
        if (typeof app.contentGap !== 'number' || !Number.isFinite(gap) || gap < 0 || gap > 64) {
          errors.push(`${prefix}: khoảng cách nhóm phải trong khoảng 0–64px.`);
        }
      }
      for (const colorKey of [
        'cardBgColor',
        'cardBorderColor',
        'inputBgColor',
        'inputBorderColor',
        'inputFocusColor',
      ]) {
        if (app[colorKey] !== undefined && typeof app[colorKey] !== 'string') {
          errors.push(`${prefix}: thuộc tính màu "${colorKey}" không hợp lệ.`);
        }
      }
    }
  }

  return errors;
}
