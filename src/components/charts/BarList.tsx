import type { ReactNode } from 'react';

export function BarList({ rows, empty = 'Chưa có dữ liệu', format }: {
  rows: { key: string; label: ReactNode; value: number; title?: string; onClick?: () => void }[];
  empty?: string;
  format?: (value: number) => string;
}) {
  if (!rows.length) return <p className="ui-hint py-4 text-center">{empty}</p>;
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <div className="ui-barlist">
      {rows.map(row => {
        const body = (
          <>
            <span title={row.title}>{row.label}</span>
            <span className="ui-barlist-bar" style={{ width: `${Math.max(1, (row.value / max) * 100)}%` }} aria-hidden="true" />
            <span>{format ? format(row.value) : row.value.toLocaleString('vi-VN')}</span>
          </>
        );
        return row.onClick
          ? <button key={row.key} type="button" className="ui-barlist-row text-left hover:bg-[var(--surface-2)] rounded" onClick={row.onClick}>{body}</button>
          : <div key={row.key} className="ui-barlist-row">{body}</div>;
      })}
    </div>
  );
}
