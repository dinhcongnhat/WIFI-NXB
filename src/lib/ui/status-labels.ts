/** One vocabulary for operational state across admin screens. */
export type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'neutral';

export const QUALITY_LABELS: Record<string, string> = {
  fresh: 'Mẫu mới',
  online: 'Trực tuyến',
  offline: 'Ngoại tuyến',
  connected: 'Đã kết nối',
  failed: 'Lỗi kết nối',
  error: 'Lỗi kết nối',
  stale: 'Dữ liệu cũ',
  missing: 'Thiếu dữ liệu',
  unavailable: 'Tạm gián đoạn',
  'source-unavailable': 'Nguồn gián đoạn',
  degraded: 'Dữ liệu dự phòng',
  retired: 'Đã gỡ',
  'not-applicable': 'Không áp dụng',
  loading: 'Đang tải',
  unknown: 'Chưa rõ',
};

export function qualityTone(value?: string | null): Tone {
  if (!value) return 'neutral';
  if (['fresh', 'online', 'connected'].includes(value)) return 'ok';
  if (['offline', 'unavailable', 'failed', 'error', 'source-unavailable'].includes(value)) return 'crit';
  if (['stale', 'missing', 'degraded'].includes(value)) return 'warn';
  return 'neutral';
}

export function qualityLabel(value?: string | null): string {
  return (value && QUALITY_LABELS[value]) || value || 'Chưa rõ';
}

/** Threshold tone: higher is worse (CPU, RAM, disk, latency). */
export function loadTone(value: number | null | undefined, warn = 80, crit = 90): Tone {
  if (value == null || !Number.isFinite(value)) return 'neutral';
  return value >= crit ? 'crit' : value >= warn ? 'warn' : 'ok';
}

/** Threshold tone: higher is better (availability, attendance). */
export function coverageTone(value: number | null | undefined, warn = 80, crit = 50): Tone {
  if (value == null || !Number.isFinite(value)) return 'neutral';
  return value < crit ? 'crit' : value < warn ? 'warn' : 'ok';
}

export const TONE_STATE: Record<Tone, string> = {
  ok: 'Bình thường',
  warn: 'Cảnh báo',
  crit: 'Sự cố',
  info: 'Thông tin',
  neutral: 'Chưa có dữ liệu',
};
