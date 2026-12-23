"use client";
import ReactEChartsCore from "echarts-for-react/lib/core";
import * as echarts from "echarts/core";
import { LineChart, BarChart, HeatmapChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkAreaComponent,
  VisualMapComponent,
  ToolboxComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { useCallback, useEffect, useRef } from "react";
echarts.use([
  LineChart,
  BarChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkAreaComponent,
  VisualMapComponent,
  ToolboxComponent,
  CanvasRenderer,
]);
import { formatTrafficRate as formatRate, trafficDirection } from "./chart-format";
import { useChartTheme } from "@/components/charts/chart-theme";
export function ChartPanel({
  title,
  children,
  source,
}: {
  title: string;
  children: React.ReactNode;
  source?: string;
}) {
  const order = title.startsWith("Lưu lượng")
    ? 1
    : title === "Sự cố theo thời gian"
      ? 2
      : title.startsWith("Số khách")
        ? 3
        : title === "Phản hồi dịch vụ"
          ? 4
          : title === "CPU (%)"
            ? 5
            : title === "RAM (%)"
              ? 6
              : 7;
  return (
    <section
      style={{ order }}
      className="ui-panel min-w-0 p-5"
    >
      <h3 className="text-base font-semibold text-ink-900">{title}</h3>
      {children}
      <p className="mt-3 text-xs text-ink-500">
        {source || "Khoảng trống biểu thị mẫu bị thiếu"}
      </p>
    </section>
  );
}
export function TimeChart({
  title,
  series,
  unit = "",
  area = false,
  compact = false,
}: {
  title: string;
  series: any[];
  unit?: string;
  area?: boolean;
  compact?: boolean;
}) {
  const theme = useChartTheme();
  const chartRef = useRef<ReturnType<
    ReactEChartsCore["getEchartsInstance"]
  > | null>(null);
  // History arrives after the empty state mounts; connect when the actual chart is ready.
  const connectChart = useCallback(
    (chart: ReturnType<ReactEChartsCore["getEchartsInstance"]>) => {
      chartRef.current = chart;
      chart.group = "monitor-time";
      echarts.connect("monitor-time");
    },
    [],
  );
  useEffect(
    () => () => {
      const chart = chartRef.current;
      if (chart && !chart.isDisposed()) chart.group = "";
    },
    [],
  );
  const rows = series
    .filter((s) => s?.data?.points?.some((p: any) => p.value !== null))
    .slice(0, 3);
  const recordedTimes = compact ? Array.from(new Set<number>(rows.flatMap((s) =>
    s.data.points.filter((p: any) => p.value != null && Number.isFinite(Number(p.at))).map((p: any) => Number(p.at)),
  ))).sort((a, b) => a - b) : [];
  const singleTime = recordedTimes.length === 1;
  const stale = series.some(
    (s) =>
      s?.quality === "stale" ||
      s?.success === false ||
      s?.data?.quality === "stale",
  );
  const seriesName = (row: any) => {
    const label = row.label || row.data.metric;
    if (unit !== "ms" || row.data.p95 == null) return label;
    const p95 = row.data.aggregation === "trung bình theo giờ" ? "p95 trung bình giờ" : "p95";
    return `${label} · ${p95} ${row.data.p95.toFixed(1)} ms`;
  };
  const option = {
    animation: false,
    color: theme.series,
    textStyle: { fontFamily: "Inter, sans-serif", fontSize: 12, color: theme.text },
    grid: compact ? { left: 42, right: 12, top: 76, bottom: 45 } : { left: 12, right: 20, top: 48, bottom: 74, containLabel: true },
    tooltip: {
      renderMode: "richText",
      trigger: "axis",
      backgroundColor: theme.tooltipBg,
      borderWidth: 0,
      textStyle: { color: theme.tooltipText, fontSize: 12 },
      formatter: (params: any[]) => {
        if (!params?.length) return "";
        return [
          new Date(Number(params[0].axisValue)).toLocaleString("vi-VN", {
            timeZone: "Asia/Bangkok",
          }),
          ...params.map((p) => {
            const value = Array.isArray(p.value) ? p.value[1] : p.value;
            return `${p.seriesName}: ${value == null ? "Không có mẫu" : unit === "bit/s" ? formatRate(Number(value)) : `${Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} ${unit}`}`;
          }),
        ].join("\n");
      },
      axisPointer: { type: "cross" },
      valueFormatter: (value: any) =>
        value == null
          ? "Không có mẫu"
          : unit === "bit/s"
            ? formatRate(Number(value))
            : `${Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} ${unit}`,
    },
    legend: {
      type: "scroll",
      top: compact ? 0 : 5,
      textStyle: { color: theme.text, fontSize: 12 },
      formatter: (name: string) => {
        if (compact) return name;
        const row = rows.find((s) => seriesName(s) === name);
        const value = row?.data?.points?.at(-1)?.value;
        return `${name}  ${value == null ? "—" : unit === "bit/s" ? formatRate(value) : `${Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} ${unit}`}`;
      },
    },
    toolbox: compact ? undefined : { feature: { dataZoom: { yAxisIndex: "none" } }, right: 0 },
    xAxis: {
      type: "time",
      min: recordedTimes.length ? recordedTimes[0] - (singleTime ? 30000 : 0) : undefined,
      max: recordedTimes.length ? recordedTimes[recordedTimes.length - 1] + (singleTime ? 30000 : 0) : undefined,
      splitNumber: compact ? 3 : 4,
      axisLabel: {
        color: theme.muted,
        hideOverlap: true,
        margin: 10,
        fontSize: 12,
        lineHeight: 15,
        formatter: (value: number) => {
          const d = new Date(value);
          if (compact) {
            return d.toLocaleTimeString("vi-VN", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", second: "2-digit" });
          }
          const hhmm = d.toLocaleTimeString("vi-VN", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false });
          const ddmm = d.toLocaleDateString("vi-VN", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit" });
          return `${hhmm}\n${ddmm}`;
        },
      },
      axisLine: { lineStyle: { color: theme.axis } },
    },
    yAxis: {
      type: "value",
      name: unit === "bit/s" ? "bps" : unit,
      ...(unit === "%" ? { min: 0, max: 100 } : {}),
      ...(unit === "khách" ? { min: 0, minInterval: 1 } : {}),
      axisLabel: {
        color: theme.muted,
        ...(unit === "bit/s" ? { formatter: formatRate } : {}),
      },
      splitLine: { lineStyle: { color: theme.grid } },
    },
    dataZoom: compact ? [{ type: "inside", filterMode: "none" }] : [
      { type: "inside", filterMode: "none" },
      { type: "slider", height: 16, bottom: 5, borderColor: theme.axis },
    ],
    series: rows.map((s, i) => ({
      name: seriesName(s),
      type: "line",
      showSymbol: s.data.points.filter((p: any) => p.value != null).length === 1,
      symbolSize: 6,
      connectNulls: false,

      areaStyle: area ? { opacity: 0.07 } : undefined,
      data: s.data.points.map((p: any) => [p.at, p.value]),
      markArea: {
        silent: true,
        data: (s.data.thresholds || [])
          .slice()
          .sort((a: any, b: any) => a.value - b.value)
          .map((t: any, i: number, thresholds: any[]) => [
            {
              yAxis: t.value,
              itemStyle: {
                color:
                  Number(t.severity) >= 4
                    ? "rgba(220,38,38,0.045)"
                    : "rgba(217,119,6,0.045)",
              },
            },
            {
              yAxis:
                thresholds[i + 1]?.value ??
                Math.max(
                  100,
                  ...s.data.points.flatMap((p: any) =>
                    p.value === null ? [] : [p.value],
                  ),
                ),
            },
          ]),
      },
      markLine: {
        silent: true,
        symbol: "none",
        data: (s.data.thresholds || []).map((t: any) => ({
          yAxis: t.value,
          name: t.name,
          lineStyle: {
            color: Number(t.severity) >= 4 ? theme.crit : theme.warn,
            type: "dashed",
          },
          label: { formatter: `${t.value}${unit}` },
        })),
      },
      itemStyle: { color: unit === "bit/s" ? (trafficDirection(s.data.metric).color === "#2563eb" ? theme.series[0] : theme.series[1]) : theme.series[i] },
      lineStyle: { width: 2 },
    })),
  };
  return (
    <ChartPanel
      title={title}
      source={
        rows.length
          ? `${rows[0].data.source || "Nguồn giám sát"} · ${rows[0].data.aggregation || "mẫu gốc"} · ${rows[0].data.lastAt ? new Date(rows[0].data.lastAt).toLocaleString("vi-VN", { timeZone: "Asia/Bangkok" }) : "chưa có thời điểm"}`
          : undefined
      }
    >
      <div role="img" aria-label={`Biểu đồ lịch sử ${title}`}>
        {rows.length ? (
          <ReactEChartsCore
            onChartReady={connectChart}
            echarts={echarts}
            option={option}
            notMerge
            style={{ height: unit === "bit/s" ? 320 : 280 }}
          />
        ) : (
          <div className="flex h-[280px] items-center justify-center text-center text-sm text-ink-500">
            {series.find((s) => s?.error)?.error ||
              "Nguồn chưa cung cấp chỉ số trong khoảng này"}
          </div>
        )}
      </div>
      {rows.length > 0 && <ChartDataTable rows={rows} unit={unit} />}
      {stale && (
        <p className="text-xs text-[var(--warn-text)]">
          Nguồn tạm ngừng. Đang hiển thị lịch sử đã lưu; mẫu có thể đã cũ.
        </p>
      )}
    </ChartPanel>
  );
}
function formatChartValue(value: unknown, unit: string) {
  if (value == null) return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return unit === "bit/s"
    ? formatRate(n)
    : `${n.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`;
}

/** Accessible table view of the plotted series: latest 50 sample times, newest first. */
function ChartDataTable({ rows, unit }: { rows: any[]; unit: string }) {
  const times = Array.from(
    new Set<number>(
      rows.flatMap((s) =>
        s.data.points
          .filter((p: any) => p.value != null && Number.isFinite(Number(p.at)))
          .map((p: any) => Number(p.at)),
      ),
    ),
  )
    .sort((a, b) => b - a)
    .slice(0, 50);
  const lookup = rows.map(
    (s) => new Map<number, unknown>(s.data.points.map((p: any) => [Number(p.at), p.value])),
  );
  return (
    <details className="ui-chart-table mt-2">
      <summary>Xem bảng số liệu</summary>
      <div className="max-h-64 overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="text-left">Thời điểm</th>
              {rows.map((s, i) => (
                <th key={i} className="text-right">{s.label || s.data.metric}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {times.map((at) => (
              <tr key={at}>
                <td className="font-mono">
                  {new Date(at).toLocaleString("vi-VN", { timeZone: "Asia/Bangkok" })}
                </td>
                {lookup.map((m, i) => (
                  <td key={i} className="text-right font-mono tabular-nums">
                    {formatChartValue(m.get(at), unit)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
export function IncidentChart({
  data,
  onBucket,
}: {
  data: any;
  onBucket: (at: number) => void;
}) {
  const theme = useChartTheme();
  const rows = data?.data?.buckets || [];
  return (
    <ChartPanel
      title="Sự cố theo thời gian"
      source={`Sự kiện giám sát · ${data?.quality || "đang tải"}${data?.data?.truncated ? " · đã giới hạn 10.000 sự kiện" : ""}`}
    >
      {rows.length ? (
        <ReactEChartsCore
          echarts={echarts}
          style={{ height: 280 }}
          onEvents={{ click: (p: any) => onBucket(rows[p.dataIndex].at) }}
          option={{
            animation: false,
            color: [theme.missing, theme.warn, theme.crit],
            textStyle: { fontFamily: "Inter, sans-serif", fontSize: 12, color: theme.text },
            tooltip: { renderMode: "richText", trigger: "axis", backgroundColor: theme.tooltipBg, borderWidth: 0, textStyle: { color: theme.tooltipText, fontSize: 12 } },
            legend: { top: 10, textStyle: { color: theme.text, fontSize: 12 } },
            grid: { left: 35, right: 10, top: 50, bottom: 40 },
            xAxis: {
              type: "category",
              data: rows.map((r: any) =>
                new Date(r.at).toLocaleString("vi-VN", {
                  timeZone: "Asia/Bangkok",
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                }),
              ),
              axisLabel: { color: theme.muted },
            },
            yAxis: {
              type: "value",
              minInterval: 1,
              splitLine: { lineStyle: { color: theme.grid } },
            },
            series: ["info", "warning", "critical"].map((k, i) => ({
              name: ["Thông tin", "Cảnh báo", "Nghiêm trọng"][i],
              type: "bar",
              stack: "events",
              data: rows.map((r: any) => r[k]),
            })),
          }}
        />
      ) : (
        <div className="flex h-[280px] items-center justify-center text-sm text-ink-500">
          {data?.error || "Đang tải lịch sử sự cố"}
        </div>
      )}
    </ChartPanel>
  );
}
export function AvailabilityChart({ series }: { series: any[] }) {
  const theme = useChartTheme();
  const rows = series.filter((s) => s?.data?.points?.length).slice(0, 8);
  const bucketMs = rows[0]?.data.bucketMs || 30_000;
  const bucket = (at: number) => Math.floor(at / bucketMs) * bucketMs;
  const timestamps = rows.flatMap(s => s.data.points.map((p: any) => bucket(p.at)));
  const first = Math.min(...timestamps);
  const last = Math.max(...timestamps);
  const times = Array.from({ length: timestamps.length ? Math.min(500, 1 + (last - first) / bucketMs) : 0 },
    (_, i) => first + i * bucketMs);
  const cells = rows.flatMap((s, y) => {
    const values = new Map<number, number | null>(s.data.points.map((p: any) => [bucket(p.at), p.value]));
    return times.map((at, x) => {
      const value = values.get(at);
      return [x, y, value == null ? -1 : value >= 1 ? 1 : 0];
    });
  });
  const timeLabel = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit",
    hour: "2-digit", minute: "2-digit", ...(bucketMs < 60_000 ? { second: "2-digit" } : {}),
  });
  return (
    <ChartPanel
      title="Khả dụng theo đối tượng"
      source={`Mỗi ô ${bucketMs / 1000 < 60 ? "30 giây" : bucketMs / 60000 + " phút"} · Xanh khi các mẫu đều khả dụng, đỏ khi có gián đoạn, xám khi thiếu toàn bộ mẫu`}
    >
      {rows.length ? (
        <ReactEChartsCore
          echarts={echarts}
          notMerge
          style={{ height: Math.max(280, rows.length * 32 + 85) }}
          option={{
            animation: false,
            tooltip: {
              renderMode: "richText",
              formatter: (p: any) =>
                `${rows[p.value[1]].data.name} · ${new Date(times[p.value[0]]).toLocaleString("vi-VN", { timeZone: "Asia/Bangkok" })} · ${p.value[2] === 1 ? "Khả dụng" : p.value[2] === 0 ? "Gián đoạn / khả dụng một phần" : "Thiếu mẫu"}`,
            },
            grid: { left: 150, right: 15, top: 10, bottom: 55 },
            xAxis: {
              type: "category",
              data: times.map(t => timeLabel.format(t)),
              axisLabel: { color: theme.muted },
            },
            yAxis: {
              type: "category",
              data: rows.map((s) => s.data.name),
              axisLabel: { width: 135, overflow: "truncate", color: theme.muted },
            },
            visualMap: {
              show: false,
              type: "piecewise",
              pieces: [
                { value: -1, color: theme.missing },
                { value: 0, color: theme.crit },
                { value: 1, color: theme.ok },
              ],
            },
            dataZoom: [{ type: "slider", height: 16, bottom: 5 }],
            series: [
              {
                type: "heatmap",
                data: cells,
                itemStyle: { borderWidth: 1, borderColor: theme.surface },
              },
            ],
          }}
        />
      ) : (
        <p className="flex min-h-[280px] items-center justify-center text-center text-sm text-ink-500">
          Chưa có lịch sử khả dụng
        </p>
      )}
    </ChartPanel>
  );
}

export function HistorySparkline({ data }: { data: any }) {
  const points: { at: number; value: number | null }[] =
    data?.data?.points || [];
  const valid = points.filter((p) => p.value !== null);
  if (valid.length < 2)
    return <span className="text-xs text-ink-500">Chưa có lịch sử</span>;
  const first = points[0].at,
    last = points[points.length - 1].at,
    min = Math.min(...valid.map((p) => p.value!)),
    max = Math.max(...valid.map((p) => p.value!));
  const segments: string[] = [];
  let path = "";
  for (const point of points) {
    if (point.value === null) {
      if (path) segments.push(path);
      path = "";
      continue;
    }
    const x = ((point.at - first) / Math.max(1, last - first)) * 76 + 2,
      y = 22 - ((point.value - min) / Math.max(1, max - min)) * 18;
    path += `${path ? " L" : "M"}${x},${y}`;
  }
  if (path) segments.push(path);
  return (
    <svg
      role="img"
      aria-label="Xu hướng từ lịch sử giám sát"
      width="80"
      height="26"
      viewBox="0 0 80 26"
      className="shrink-0"
    >
      <title>{`${data.data.source || "Nguồn giám sát"} · ${data.data.aggregation || "mẫu gốc"} · ${new Date(last).toLocaleString("vi-VN", { timeZone: "Asia/Bangkok" })}${data.quality === "stale" || data.data.quality === "stale" ? " · cũ" : ""}`}</title>
      {segments.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="var(--series-1)" strokeWidth="1.5" />
      ))}
    </svg>
  );
}
