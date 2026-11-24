/** Inline trend line. Null values break the line instead of being bridged. */
export function Sparkline({ values, width = 96, height = 28, label, threshold, max: fixedMax }: {
  values: (number | null)[];
  width?: number;
  height?: number;
  label?: string;
  threshold?: number;
  max?: number;
}) {
  const valid = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (valid.length < 2) return <span className="ui-hint">{label ? '' : '—'}</span>;
  const min = fixedMax != null ? 0 : Math.min(...valid);
  const max = Math.max(fixedMax ?? -Infinity, ...valid, threshold ?? -Infinity);
  const y = (v: number) => height - 3 - ((v - min) / Math.max(1e-9, max - min)) * (height - 6);
  const step = width / Math.max(1, values.length - 1);
  const segments: string[] = [];
  let current = '';
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) { if (current) segments.push(current); current = ''; return; }
    current += `${current ? ' L' : 'M'}${(i * step).toFixed(1)},${y(v).toFixed(1)}`;
  });
  if (current) segments.push(current);
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ maxWidth: width }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className="shrink-0">
      {threshold != null && <line x1="0" x2={width} y1={y(threshold)} y2={y(threshold)} stroke="var(--warn)" strokeDasharray="3 3" strokeWidth="1" />}
      {segments.map((d, i) => <path key={i} d={d} fill="none" stroke="var(--series-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}
