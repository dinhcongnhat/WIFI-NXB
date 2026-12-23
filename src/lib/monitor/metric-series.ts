import { zabbix, type ZabbixItem } from "./zabbix";
import { availability, availabilityBuckets, downsample, percentile, type Point } from "./analytics";
import { redis } from "@/lib/redis";

export const METRICS = [
  "cpu.percent",
  "memory.percent",
  "disk.percent",
  "rx.bytes_sec",
  "tx.bytes_sec",
  "clients.count",
  "response.ms",
  "available",
  "uptime.seconds",
];

function defaultUnits(metric: string): string {
  if (metric.endsWith(".percent")) return "%";
  if (metric.includes("bytes_sec")) return "B/s";
  if (metric.includes(".ms") || metric === "response.ms") return "ms";
  if (metric.includes("clients")) return "khách";
  if (metric.includes("uptime")) return "s";
  return "";
}

export async function metricSeries(
  target: any,
  metric: string,
  seconds: number,
  suppliedItems?: ZabbixItem[],
  windowEnd?: number,
) {
  const end = windowEnd ?? Date.now();
  const start = end - seconds * 1000;
  const gap = seconds > 86400 ? 3_600_001 : 95_000;

  let points: Point[] = [];
  let itemUnits: string | undefined = undefined;
  let thresholds: { value: number; severity: string; name: string }[] = [];
  let thresholdQuality = "fresh";
  let dataSource = "direct";
  let unsupported = false;

  // 1. Try Zabbix if configured and target is mapped
  if (
    target?.zabbixHostId &&
    process.env.ZABBIX_API_URL &&
    process.env.ZABBIX_API_TOKEN
  ) {
    try {
      const items = suppliedItems ?? (await zabbix.items(target.zabbixHostId));
      const item = items.find(
        (i) => i.key_ === (target.metadata?.itemKeys?.[metric] || metric),
      );
      unsupported = !item;
      if (item) {
        itemUnits = item.units;
        const zabbixPoints = (
          await zabbix.history(item, seconds, windowEnd)
        ).filter(
          (p) =>
            windowEnd === undefined ||
            (p.at >= windowEnd - seconds * 1000 && p.at <= windowEnd),
        );
        if (zabbixPoints.length > 0) {
          points = zabbixPoints;
          dataSource = "zabbix";
        }

        if (metric.endsWith(".percent")) {
          try {
            const triggers = await zabbix.call<any[]>("trigger.get", {
              itemids: [item.itemid],
              output: ["description", "expression", "priority"],
              expandExpression: true,
              filter: { status: "0" },
            });
            thresholds = triggers.flatMap((t) => {
              const expression = String(t.expression);
              const matches = Array.from(
                expression.matchAll(
                  /(?:min|max|avg|last)\(([^)]*)\)\s*(?:>=|>)\s*(\d+(?:\.\d+)?)/g,
                ),
              );
              const isThisItem = (args: string) =>
                args.includes(`/${item.key_},`) ||
                args.endsWith(`/${item.key_}`);
              if (matches.length !== 1 || !isThisItem(matches[0][1])) return [];
              const remainder = expression
                .replace(matches[0][0], "")
                .replace(/count\(([^)]*)\)\s*>=\s*\d+/g, (full, args) =>
                  isThisItem(args) ? "" : full,
                )
                .replace(/\band\b/g, "")
                .replace(/[()\s]/g, "");
              if (remainder) return [];
              return [
                {
                  value: Number(matches[0][2]),
                  severity: String(t.priority),
                  name: t.description,
                },
              ];
            });
          } catch {
            thresholdQuality = "unavailable";
          }
        }
      }
    } catch {
      // Zabbix failed, fall back to direct Redis/DB telemetry
    }
  }

  // 2. If no points from Zabbix, pull from Redis time series
  if (points.length === 0) {
    try {
      let rawPoints = await redis.lrange(`monitor:ts:${target.id}:${metric}`, 0, -1);
      if (!rawPoints || rawPoints.length === 0) {
        rawPoints = await redis.lrange(`monitor:ts:${target.key}:${metric}`, 0, -1);
      }
      if (rawPoints && rawPoints.length > 0) {
        const parsed: Point[] = rawPoints
          .map((r) => {
            try {
              const p = JSON.parse(r);
              return Number.isFinite(p?.at) && (p.value === null || Number.isFinite(p.value))
                ? { at: p.at, value: p.value,
                    ...(Number.isFinite(p.samples) && p.samples >= 0 ? { samples: p.samples } : {}),
                    ...(Number.isFinite(p.maximum) ? { maximum: p.maximum } : {}) }
                : null;
            } catch {
              return null;
            }
          })
          .filter(Boolean) as Point[];

        points = parsed
          .filter((p) => p.at >= start && p.at <= end)
          .sort((a, b) => a.at - b.at);
        dataSource = "telemetry";
      }
    } catch {}
  }

  if (unsupported && points.length === 0) throw new Error("Chỉ số không được hỗ trợ trên thiết bị này");

  // Current metadata snapshots cannot establish historical measurements.
  // Only recorded Zabbix or collector points belong in this series.

  // Construct series with gaps
  const series: Point[] = [];
  for (const p of points) {
    const previous = series.at(-1);
    if (previous && p.at - previous.at > gap) {
      series.push({ at: previous.at + gap, value: null });
    }
    series.push(p);
  }

  const lastAt = points.filter((point) => point.value !== null).at(-1)?.at;
  if (!series.length || series[0].at - start > gap) {
    series.unshift({ at: start, value: null });
  }
  if (!lastAt || end - lastAt > gap) {
    series.push({ at: end, value: null });
  }

  let weightedTotal = 0, sampleCount = 0;
  for (const point of points) {
    if (point.value === null) continue;
    const weight = point.samples ?? 1;
    weightedTotal += point.value * weight;
    sampleCount += weight;
  }

  return {
    stats: {
      average: sampleCount ? weightedTotal / sampleCount : null,
      max: sampleCount ? Math.max(...points.flatMap(p => p.value === null ? [] : [Number.isFinite(p.maximum) ? p.maximum! : p.value])) : null,
    },
    targetId: target.id,
    name: target.name,
    metric,
    units: (dataSource === "zabbix" ? itemUnits : undefined) || defaultUnits(metric),
    ...(metric === "available" ? availabilityBuckets(series, seconds) : { points: downsample(series) }),
    thresholds,
    thresholdQuality,
    lastAt,
    quality: lastAt
      ? end - lastAt > (seconds > 86400 ? 7_200_000 : gap)
        ? "stale"
        : "fresh"
      : "missing",
    source: dataSource,
    p95: percentile(points),
    availability:
      metric === "available"
        ? availability(
            seconds > 86400
              ? points.map((p) => ({ ...p, samples: p.samples ?? 0 }))
              : points,
            start,
            end,
            seconds > 86400 ? 3_600_000 : gap,
          )
        : undefined,
    availabilityEstimated: metric === "available" && seconds > 86400,
    availabilityReason:
      metric === "available" && seconds > 86400
        ? "Ước tính độ phủ từ lịch sử collector"
        : undefined,
    aggregation: seconds > 86400 ? "trung bình theo giờ" : "mẫu gốc",
  };
}
