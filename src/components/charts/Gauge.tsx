import type { Tone } from '@/lib/ui/status-labels';
import { TONE_STATE, coverageTone, loadTone } from '@/lib/ui/status-labels';

const R = 50, C = 2 * Math.PI * R, ARC = C * (240 / 360);

function segment(from: number, to: number, stroke: string, width: number, cap: 'butt' | 'round' = 'butt') {
  const a = Math.max(0, Math.min(1, from)), b = Math.max(a, Math.min(1, to));
  return <circle cx="60" cy="60" r={R} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap={cap}
    strokeDasharray={`${(ARC * (b - a)).toFixed(2)} ${C.toFixed(2)}`} strokeDashoffset={(-ARC * a).toFixed(2)} transform="rotate(150 60 60)" />;
}

/**
 * 240° arc gauge. Zones on the track mirror Zabbix trigger thresholds; the value text is always ink,
 * and the state line names the zone so colour is never the only cue.
 */
export function Gauge({
  label,
  value,
  max = 100,
  unit = '%',
  display,
  warn = 80,
  crit = 90,
  higherIsBetter = false,
  size = 140,
  state,
  tone: toneOverride,
}: {
  label: string;
  value: number | null | undefined;
  max?: number;
  unit?: string;
  display?: string;
  warn?: number;
  crit?: number;
  higherIsBetter?: boolean;
  size?: number;
  state?: string;
  tone?: Tone;
}) {
  const has = value != null && Number.isFinite(value);
  const pct = has ? Math.max(0, Math.min(1, (value as number) / max)) : 0;
  const scaled = has ? ((value as number) / max) * 100 : null;
  const tone: Tone = toneOverride ?? (higherIsBetter ? coverageTone(scaled, warn, crit) : loadTone(scaled, warn, crit));
  const stroke = tone === 'crit' ? 'var(--crit)' : tone === 'warn' ? 'var(--warn)' : higherIsBetter ? 'var(--ok)' : 'var(--series-1)';
  const width = 10;
  const text = display ?? (has ? (value as number).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) : '—');
  return (
    <div className="ui-gauge">
      <div className="ui-gauge-dial" style={{ width: size, height: size * 0.88 }}>
        <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`${label}: ${has ? `${text}${unit}` : 'chưa có dữ liệu'}`}>
          {segment(0, 1, 'var(--line)', width)}
          {!has ? null : higherIsBetter ? (
            <>{segment(0, crit / 100, 'var(--zone-crit)', width)}{segment(crit / 100, warn / 100, 'var(--zone-warn)', width)}</>
          ) : (
            <>{segment(warn / 100, crit / 100, 'var(--zone-warn)', width)}{segment(crit / 100, 1, 'var(--zone-crit)', width)}</>
          )}
          {has && pct > 0 && segment(0, pct, stroke, width, 'round')}
        </svg>
        <div className="ui-gauge-value" style={{ top: size * 0.34, fontSize: size >= 140 ? 32 : 26 }}>
          {text}{has && unit && <small>{unit}</small>}
        </div>
      </div>
      <div className="ui-gauge-label">{label}</div>
      <div className="ui-gauge-state" data-tone={tone}>{state ?? TONE_STATE[tone]}</div>
    </div>
  );
}
