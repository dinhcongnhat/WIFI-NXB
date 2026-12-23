"use client";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Gauge } from "@/components/charts/Gauge";
import { BarList } from "@/components/charts/BarList";
import { KpiTile, Panel, StatusPill } from "@/components/ui/operations";
import { qualityLabel, qualityTone, type Tone } from "@/lib/ui/status-labels";

type Target = {
  id: string;
  key: string;
  name: string;
  kind: string;
  status: string;
  lastSeenAt?: string;
  quality: string;
  metadata: any;
};

export const DEVICE_KINDS = ["ap", "router", "gateway", "switch", "controller"];

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Overall state + one freshness stamp per source; failing sources say why. */
export function HealthStrip({
  connections,
  collector,
  openEvents,
  eventsAvailable,
  failures,
}: {
  connections: { id: string; name: string; provider: string; status: string }[];
  collector?: { quality?: string; at?: string };
  openEvents: number;
  eventsAvailable: boolean;
  failures: { name: string; reason: string }[];
}) {
  const sourceDown = connections.some((c) => qualityTone(c.status) === "crit") || qualityTone(collector?.quality) === "crit";
  const tone: Tone = sourceDown ? "crit" : openEvents > 0 || failures.length ? "warn" : eventsAvailable ? "ok" : "neutral";
  const label =
    tone === "crit" ? "Có nguồn gián đoạn" : tone === "warn" ? `Cần chú ý${openEvents ? ` · ${openEvents} cảnh báo` : ""}` : tone === "ok" ? "Bình thường" : "Chưa xác định";
  const Icon = tone === "crit" ? XCircle : tone === "warn" ? AlertTriangle : CheckCircle2;
  return (
    <section aria-label="Tình trạng chung" className="ui-panel ui-health-strip">
      <div className="ui-health-head">
        <StatusPill tone={tone} icon={<Icon aria-hidden="true" />}>
          <strong className="font-semibold">{label}</strong>
        </StatusPill>
        <span className="ui-hint">
          Chu kỳ 30 giây
          {collector?.at && (
            <>
              {" · "}
              <time dateTime={collector.at}>
                {new Date(collector.at).toLocaleTimeString("vi-VN", { timeZone: "Asia/Bangkok", hour12: false })}
              </time>
            </>
          )}
        </span>
      </div>
      <div className="ui-health-sources">
        <span className="ui-stamp" data-tone={qualityTone(collector?.quality || "unknown")} title="Nguồn dữ liệu giám sát">
          <span className="ui-dot" data-tone={qualityTone(collector?.quality || "unknown")} aria-hidden="true" />
          <span className="ui-stamp-text"><span>Nguồn dữ liệu giám sát</span> · <span>{qualityLabel(collector?.quality || "unknown")}</span></span>
        </span>
        {connections.map((c) => (
          <span key={c.id} className="ui-stamp" data-tone={qualityTone(c.status)} title={`${c.name || c.provider} · ${qualityLabel(c.status)}`}>
            <span className="ui-dot" data-tone={qualityTone(c.status)} aria-hidden="true" />
            <span className="ui-stamp-text">{(c.name || c.provider).replace(/^MikroTik - /, "")} · {qualityLabel(c.status)}</span>
          </span>
        ))}
        {failures.slice(0, 3).map((f) => (
          <span key={f.name} className="ui-stamp" data-tone="warn" title={`${f.name} · ${f.reason}`}>
            <span className="ui-dot" data-tone="warn" aria-hidden="true" />
            <span className="ui-stamp-text">{f.name} · {f.reason}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

export function GaugeRow({ targets, sla, clients }: { targets: Target[]; sla?: number | null; clients: number | null }) {
  const host = targets.find((t) => t.kind === "host" || t.key?.startsWith("external."));
  const metrics = host?.quality === "fresh" ? host.metadata?.metrics || {} : {};
  const devices = targets.filter((t) => DEVICE_KINDS.includes(t.kind));
  const online = devices.filter((t) => t.status === "online" && t.quality === "fresh").length;
  const offline = devices.filter(t => t.status === "offline" && t.quality === "fresh").length;
  const unknown = devices.length - online - offline;
  return (
    <section aria-label="Chỉ số chính" className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-5">
      <Gauge label="CPU máy chủ" value={num(metrics["cpu.percent"])} />
      <Gauge label="RAM máy chủ" value={num(metrics["memory.percent"])} />
      <Gauge label="Ổ đĩa máy chủ" value={num(metrics["disk.percent"])} warn={85} crit={95} />
      <Gauge
        label="Thiết bị trực tuyến"
        value={devices.length ? (online / devices.length) * 100 : null}
        display={devices.length ? String(online) : "—"}
        unit={devices.length ? `/${devices.length}` : ""}
        higherIsBetter
        warn={95}
        crit={80}
        state={devices.length ? (unknown ? `${offline} ngoại tuyến · ${unknown} chưa rõ` : offline ? `${offline} thiết bị ngoại tuyến` : "Tất cả trực tuyến") : "Chưa có thiết bị"}
      />
      <div className="col-span-2 grid min-w-0 grid-cols-2 gap-4 md:col-span-4 xl:col-span-1 xl:grid-cols-1">
        <KpiTile label="Khả dụng 30 ngày" value={sla != null ? sla.toLocaleString("vi-VN", { maximumFractionDigits: 2 }) : "—"} unit={sla != null ? "%" : undefined} />
        <KpiTile label="Khách WiFi đang kết nối" value={clients != null ? clients.toLocaleString("vi-VN") : "—"} />
      </div>
    </section>
  );
}

const fmtMs = (value: number | null) =>
  value == null ? "—" : value >= 1000 ? `${(value / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} s` : `${Math.round(value)} ms`;

export function PortalApiPanel({ targets, warnMs = 2000, critMs = 5000 }: { targets: Target[]; warnMs?: number; critMs?: number }) {
  const rows = targets.filter((t) => t.kind === "api").sort((a, b) => a.key.localeCompare(b.key));
  return (
    <Panel
      title="API Portal"
      description="Lượt truy cập thật của khách, đo tại Caddy."
      actions={<span className="ui-stamp">Cửa sổ 30 giây · ngưỡng p95 {fmtMs(warnMs)}</span>}
      bodyClassName=""
    >
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="ui-table-cards w-full text-left text-sm">
            <thead className="bg-[var(--surface-2)] text-xs text-ink-500">
              <tr>
                <th scope="col" className="px-5 py-2.5 font-semibold">Endpoint</th>
                <th scope="col" className="px-4 py-2.5 text-right font-semibold">Lượt/phút</th>
                <th scope="col" className="px-4 py-2.5 text-right font-semibold">p95</th>
                <th scope="col" className="px-4 py-2.5 text-right font-semibold">p50</th>
                <th scope="col" className="px-4 py-2.5 text-right font-semibold">Lỗi 5xx</th>
                <th scope="col" className="px-5 py-2.5 font-semibold">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const m = t.metadata?.metrics || {};
                const p95 = num(m["http.latency.p95.ms"]);
                const err = num(m["http.5xx.percent"]);
                const rpm = num(m["http.rpm"]);
                const stale = qualityTone(t.quality) !== "ok";
                const tone: Tone = stale ? "warn" : (err ?? 0) > 5 && (rpm ?? 0) >= 5 ? "crit" : p95 != null && p95 > critMs ? "crit" : p95 != null && p95 > warnMs ? "warn" : "ok";
                const state = stale ? "Dữ liệu cũ" : tone === "crit" ? "Sự cố" : tone === "warn" ? "Chậm" : rpm ? "Bình thường" : "Không có lượt";
                return (
                  <tr key={t.id} className="border-t border-line">
                    <td className="px-5 py-3" data-label="Endpoint">
                      <div className="font-mono text-xs font-medium text-ink-900">{t.name.replace(/^API |^Trang /, "")}</div>
                      <div className="text-xs text-ink-500">{t.metadata?.label}</div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="Lượt/phút">{rpm == null ? "—" : rpm.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink-900" data-label="p95">{fmtMs(p95)}</td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="p50">{fmtMs(num(m["http.latency.p50.ms"]))}</td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="Lỗi 5xx">{err == null ? "—" : `${err.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`}</td>
                    <td className="px-5 py-3" data-label="Trạng thái"><StatusPill tone={rpm || stale ? tone : "neutral"}>{state}</StatusPill></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ui-hint px-5 py-6 text-center">Chưa có số liệu. Backend cần đọc được access log Caddy (biến MONITOR_PORTAL_ACCESS_LOG).</p>
      )}
    </Panel>
  );
}

export function TopList({ title, targets, metric, unit, filter, onPick }: {
  title: string;
  targets: Target[];
  metric: string;
  unit: string;
  filter?: (t: Target) => boolean;
  onPick: (id: string) => void;
}) {
  const rows = targets
    .filter((t) => t.quality === "fresh" && t.status !== "source-unavailable" && (!filter || filter(t)) && num(t.metadata?.metrics?.[metric]) != null)
    .sort((a, b) => b.metadata.metrics[metric] - a.metadata.metrics[metric])
    .slice(0, 5)
    .map((t) => ({ key: t.id, label: t.name, title: t.metadata?.ip || t.metadata?.model, value: t.metadata.metrics[metric] as number, onClick: () => onPick(t.id) }));
  return (
    <Panel title={title}>
      <BarList rows={rows} format={(v) => `${v.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}${unit}`} empty="Chưa có số liệu" />
    </Panel>
  );
}

/** Sources whose last collection failed within 10 minutes, with the collector's reason. */
export function sourceFailures(targets: Target[], connections: { id: string; name: string; provider: string }[]) {
  const seen = new Map<string, { name: string; reason: string }>();
  for (const t of targets as (Target & { connectionId?: string })[]) {
    const at = Date.parse(t.metadata?.sourceFailedAt || "");
    if (t.status !== "source-unavailable" || !Number.isFinite(at) || Date.now() - at > 600_000 || !t.connectionId) continue;
    const c = connections.find((x) => x.id === t.connectionId);
    if (!seen.has(t.connectionId)) seen.set(t.connectionId, { name: c?.name || c?.provider || "Nguồn mạng", reason: humanReason(t.metadata?.sourceError) });
  }
  return [...seen.values()];
}

function humanReason(reason?: string) {
  if (!reason) return "không thu được dữ liệu";
  if (/ssh/i.test(reason) && /auth|unavailable/i.test(reason)) return "sai xác thực SSH";
  if (/timeout|timed out/i.test(reason)) return "hết thời gian chờ";
  if (/ECONNREFUSED|unreachable|EHOSTUNREACH/i.test(reason)) return "không kết nối được";
  return reason.length > 48 ? `${reason.slice(0, 45)}…` : reason;
}
