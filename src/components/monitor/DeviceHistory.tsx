"use client";
import { useEffect, useState } from "react";
import { authenticatedFetch } from "@/lib/api";
import { TimeChart } from "./MonitorCharts";
import { trafficSeries } from "./chart-format";

/**
 * 24-hour history for one network device, read from the monitoring API (Zabbix-backed).
 * No new backend: finds the monitoring target for this device, then asks /metrics/batch.
 */
export function DeviceHistory({ host, kinds, title = "Lịch sử 24 giờ" }: { host?: string | null; kinds: string[]; title?: string }) {
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [rows, setRows] = useState<Record<string, any>>({});
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    let alive = true;
    const scope = new URLSearchParams(window.location.search).get("connectionId");
    const load = async () => {
      try {
        const q = new URLSearchParams(scope ? { connectionId: scope } : {});
        const targets = (await (await authenticatedFetch(`/api/monitor/targets?${q}`)).json())?.data || [];
        const candidates = targets.filter((t: any) => kinds.includes(t.kind));
        const match =
          candidates.find((t: any) => host && [t.metadata?.ip, t.metadata?.host, t.metadata?.address].includes(host)) ||
          (candidates.length === 1 ? candidates[0] : null);
        if (!alive) return;
        if (!match) { setState("missing"); return; }
        setTarget({ id: match.id, name: match.name });
        const m = new URLSearchParams({ targetIds: match.id, metrics: "cpu.percent,memory.percent,rx.bytes_sec,tx.bytes_sec", time: "24h" });
        const batch = (await (await authenticatedFetch(`/api/monitor/metrics/batch?${m}`)).json())?.data || [];
        if (!alive) return;
        setRows(Object.fromEntries(batch.map((row: any) => [row.metric, row])));
        setState("ready");
      } catch {
        if (alive) setState("missing");
      }
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, [host, kinds.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  if (state === "missing")
    return <p className="ui-hint ui-panel p-4">{title}: chưa có lịch sử trên Zabbix cho thiết bị này.</p>;
  const series = (key: string, label: string) => ({ ...(rows[key] || {}), label });
  return (
    <div className="grid gap-5 xl:grid-cols-2" aria-label={target ? `${title} · ${target.name}` : title}>
      <TimeChart title="Lưu lượng · 24 giờ" unit="bit/s" area series={["rx.bytes_sec", "tx.bytes_sec"].map((key) => trafficSeries(series(key, key)))} />
      <TimeChart title="CPU và RAM (%) · 24 giờ" unit="%" series={[series("cpu.percent", "CPU"), series("memory.percent", "RAM")]} />
    </div>
  );
}
