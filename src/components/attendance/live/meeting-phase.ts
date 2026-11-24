import type { MeetingBreakDto } from '@/types/attendance';

export const PHASES = ['Chuẩn bị', 'Điểm danh sớm', 'Đang họp', 'Giải lao', 'Kết thúc'] as const;

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Index into PHASES for the current moment. */
export function meetingPhase(input: { status: string; startMs: number; now: number; inBreak: boolean }): number {
  if (input.status === 'ENDED') return 4;
  if (input.inBreak) return 3;
  if (['READY', 'ACTIVE'].includes(input.status) && input.startMs > input.now) return 1;
  if (input.status === 'ACTIVE') return 2;
  return 0;
}

export interface MeetingClock { label: string; value: string }

export function meetingClocks(input: {
  status: string; startMs: number; endMs: number; endedMs: number; openEnded: boolean; now: number;
  currentBreak: MeetingBreakDto | null;
}): MeetingClock[] {
  const { status, startMs, endMs, endedMs, openEnded, now, currentBreak } = input;
  if (status === 'ENDED') {
    const end = Number.isFinite(endedMs) ? endedMs : endMs;
    return [{ label: 'Thời lượng', value: clock((end - startMs) / 1000) }];
  }
  if (startMs > now) return [{ label: 'Bắt đầu sau', value: clock((startMs - now) / 1000) }];
  const clocks: MeetingClock[] = [{ label: 'Đã họp', value: clock((now - startMs) / 1000) }];
  if (currentBreak) clocks.push({ label: 'Giải lao còn', value: clock((Date.parse(currentBreak.endedAt) - now) / 1000) });
  else if (!openEnded && endMs > now) clocks.push({ label: 'Còn lại', value: clock((endMs - now) / 1000) });
  return clocks;
}
