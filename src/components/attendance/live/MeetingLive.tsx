'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Check, Minimize2, Wifi, WifiOff, Loader2 } from 'lucide-react';
import { Gauge } from '@/components/charts/Gauge';
import { BarList } from '@/components/charts/BarList';
import { Sparkline } from '@/components/charts/Sparkline';
import { KpiTile, StatusPill } from '@/components/ui/operations';
import type { Tone } from '@/lib/ui/status-labels';
import type { AttendanceRegistrationDto, AttendanceSessionStats, MeetingWifiStatusDto, TargetAccessPoint } from '@/types/attendance';
import { PHASES, type MeetingClock } from './meeting-phase';

export function MeetingPhaseBar({ phase, clocks }: { phase: number; clocks: MeetingClock[] }) {
  return (
    <section aria-label="Tiến trình buổi họp" className="ui-panel meeting-phase">
      <ol>
        {PHASES.map((label, index) => {
          const state = index === phase ? 'current' : index < phase ? 'done' : 'todo';
          return (
            <li key={label} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="meeting-phase-mark" aria-hidden="true">{state === 'done' && <Check />}</span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>
      <div className="meeting-clocks">
        {clocks.map(c => (
          <div key={c.label}><span>{c.label}</span><strong>{c.value}</strong></div>
        ))}
      </div>
    </section>
  );
}

const WIFI: Record<MeetingWifiStatusDto['status'], { label: string; tone: Tone }> = {
  preparing: { label: 'Đang chờ xác nhận WiFi', tone: 'warn' },
  applying: { label: 'Đang áp dụng WiFi', tone: 'warn' },
  active: { label: 'WiFi phòng họp đã sẵn sàng', tone: 'ok' },
  restoring: { label: 'Đang khôi phục WiFi thường ngày', tone: 'warn' },
  blocked: { label: 'WiFi cần kiểm tra', tone: 'crit' },
  idle: { label: 'WiFi thường ngày', tone: 'neutral' },
};

export function wifiState(status?: MeetingWifiStatusDto) {
  return WIFI[status?.status || 'preparing'];
}

export function MeetingWifiPill({ status }: { status?: MeetingWifiStatusDto }) {
  const s = wifiState(status);
  const Icon = s.tone === 'crit' ? WifiOff : s.tone === 'warn' ? Loader2 : Wifi;
  return (
    <span title={status?.message || undefined} className="inline-flex flex-wrap items-center gap-2">
      <StatusPill tone={s.tone} icon={<Icon className={s.tone === 'warn' ? 'animate-spin' : ''} aria-hidden="true" />}>
        <span className="font-semibold">{s.label}</span>
      </StatusPill>
      {s.tone === 'crit' && status?.message && <span className="ui-hint" style={{ color: 'var(--crit-text)' }}>{status.message}</span>}
    </span>
  );
}

export type RegistrationFilter = 'ALL' | 'PRESENT' | 'TEMPORARY_ABSENT' | 'ALERT_ABSENT' | 'UNKNOWN';

export function MeetingKpis({ stats, filter, onFilter, threshold }: {
  stats?: AttendanceSessionStats;
  filter: RegistrationFilter;
  onFilter: (value: RegistrationFilter) => void;
  threshold: number;
}) {
  const total = stats?.totalRegistered || 0, present = stats?.presentCount || 0;
  const rate = total ? (present / total) * 100 : null;
  const tiles: { key: RegistrationFilter; label: string; value: number; sub: string; tone?: Tone }[] = [
    { key: 'ALL', label: 'Đã đăng ký', value: total, sub: 'Tất cả đại biểu' },
    { key: 'PRESENT', label: 'Hiện diện', value: present, sub: 'Đang trong phòng', tone: 'ok' },
    { key: 'TEMPORARY_ABSENT', label: 'Mất kết nối', value: stats?.temporaryAbsentCount || 0, sub: 'Đang đếm ngưỡng', tone: 'warn' },
    { key: 'ALERT_ABSENT', label: 'Vắng quá ngưỡng', value: stats?.alertAbsentCount || 0, sub: `Quá ${threshold} phút`, tone: 'crit' },
    { key: 'UNKNOWN', label: 'Chưa xác định', value: stats?.unknownCount || 0, sub: 'Chờ đồng bộ tín hiệu AP', tone: 'neutral' },
  ];
  return (
    <section aria-label="Chỉ số điểm danh" className="meeting-kpis">
      <Gauge label="Tỷ lệ có mặt" value={rate} higherIsBetter warn={80} crit={50} state={total ? `${present} / ${total} đại biểu` : 'Chưa có đại biểu'} />
      <div className="meeting-kpi-grid">
        {tiles.map(t => (
          <KpiTile key={t.key} label={t.label} value={t.value.toLocaleString('vi-VN')} sub={t.sub} tone={t.tone}
            pressed={filter === t.key} onClick={() => onFilter(filter === t.key && t.key !== 'ALL' ? 'ALL' : t.key)} />
        ))}
      </div>
    </section>
  );
}

/** Present count since this page was opened (in-browser history only). */
export function PresenceTrend({ values }: { values: (number | null)[] }) {
  const valid = values.filter((v): v is number => v != null);
  if (valid.length < 2) return <p className="ui-hint">Đang ghi nhận; biểu đồ hiện sau vài lần cập nhật.</p>;
  return (
    <div>
      <Sparkline values={values} width={280} height={72} label={`Số đại biểu hiện diện, từ ${valid[0]} đến ${valid[valid.length - 1]}`} />
      <div className="mt-1 flex justify-between text-xs text-ink-500"><span>Lúc mở trang · {valid[0]}</span><span>Hiện tại · {valid[valid.length - 1]}</span></div>
    </div>
  );
}

export function apLoad(registrations: AttendanceRegistrationDto[], aps: TargetAccessPoint[] = []) {
  const counts = new Map<string, number>();
  for (const r of registrations) {
    const mac = r.currentApMac?.trim().toLowerCase();
    if (r.status === 'PRESENT' && mac) counts.set(mac, (counts.get(mac) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([mac, value]) => ({ key: mac, label: aps.find(ap => ap.mac.trim().toLowerCase() === mac)?.name || mac, title: mac, value }))
    .sort((a, b) => b.value - a.value);
}

export function ApLoadList({ registrations, aps }: { registrations: AttendanceRegistrationDto[]; aps?: TargetAccessPoint[] }) {
  return <BarList rows={apLoad(registrations, aps)} empty="Chưa có đại biểu hiện diện" />;
}

/** Signal strength as 4 bars; colour stays neutral (text carries the dBm value). */
export function SignalBars({ rssi }: { rssi?: number | null }) {
  const level = rssi == null ? 0 : rssi >= -55 ? 4 : rssi >= -62 ? 3 : rssi >= -70 ? 2 : 1;
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true" className="shrink-0">
      {[0, 1, 2, 3].map(i => (
        <rect key={i} x={i * 4.3} y={10 - i * 3} width="3" height={4 + i * 3} rx="1" fill={i < level ? 'var(--ink-700)' : 'var(--line-strong)'} />
      ))}
    </svg>
  );
}

/** Keeps a short in-browser history of present count (one point per update). */
export function usePresenceTrend(present: number | undefined, key: string) {
  const [points, setPoints] = useState<(number | null)[]>([]);
  const last = useRef<string>('');
  useEffect(() => { setPoints([]); last.current = ''; }, [key]);
  useEffect(() => {
    if (present == null) return;
    const marker = `${present}:${Math.floor(Date.now() / 5000)}`;
    if (marker === last.current) return;
    last.current = marker;
    setPoints(previous => [...previous.slice(-119), present]);
  }, [present]);
  return points;
}

/** Room display: counts only — no MAC/IP or personal data on a projected screen. */
export function MeetingPresentation({ containerRef, active, onExit, name, location, ssid, stats, registrations, aps, clocks, wifi, now }: {
  containerRef: RefObject<HTMLDivElement | null>;
  active: boolean;
  onExit: () => void;
  name: string;
  location?: string | null;
  ssid: string;
  stats?: AttendanceSessionStats;
  registrations: AttendanceRegistrationDto[];
  aps?: TargetAccessPoint[];
  clocks: MeetingClock[];
  wifi?: MeetingWifiStatusDto;
  now: number;
}) {
  const total = stats?.totalRegistered || 0, present = stats?.presentCount || 0;
  const wifiInfo = wifiState(wifi);
  return (
    <div ref={containerRef} className={`meeting-present ${active ? 'is-active' : ''}`} aria-hidden={!active} role={active ? 'dialog' : undefined} aria-label={active ? 'Chế độ trình chiếu' : undefined}>
      <header>
        <div className="min-w-0">
          <div className="ui-eyebrow">Điểm danh họp{location ? ` · ${location}` : ''}</div>
          <h2>{name}</h2>
        </div>
        <div className="meeting-present-clock">{new Date(now).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false })}</div>
        <button type="button" className="ui-btn ui-icon-btn" onClick={onExit} aria-label="Thoát trình chiếu"><Minimize2 /></button>
      </header>
      <main>
        <Gauge label="Tỷ lệ có mặt" value={total ? (present / total) * 100 : null} higherIsBetter warn={80} crit={50} size={360} state={`${present} / ${total} đại biểu`} />
        <div className="meeting-present-side">
          <div className="meeting-present-grid">
            <div><span>Đã đăng ký</span><strong>{total}</strong></div>
            <div><span><i className="ui-dot" data-tone="ok" />Hiện diện</span><strong>{present}</strong></div>
            <div><span><i className="ui-dot" data-tone="warn" />Mất kết nối</span><strong>{stats?.temporaryAbsentCount || 0}</strong></div>
            <div><span><i className="ui-dot" data-tone="crit" />Vắng quá ngưỡng</span><strong>{stats?.alertAbsentCount || 0}</strong></div>
          </div>
          <div className="meeting-present-row">
            <div className="ui-panel ui-panel-body"><h3>Đại biểu theo AP</h3><ApLoadList registrations={registrations} aps={aps} /></div>
            <div className="ui-panel ui-panel-body meeting-present-clocks">{clocks.map(c => <div key={c.label}><span>{c.label}</span><strong>{c.value}</strong></div>)}</div>
          </div>
        </div>
      </main>
      <footer>
        <span data-tone={wifiInfo.tone}>{wifiInfo.tone === 'ok' ? <>Kết nối WiFi “{ssid}” để điểm danh</> : wifiInfo.label}</span>
        <span className="font-mono">{stats?.lastSyncTime ? `Cập nhật ${new Date(stats.lastSyncTime).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}` : 'Chờ dữ liệu'}</span>
      </footer>
    </div>
  );
}
