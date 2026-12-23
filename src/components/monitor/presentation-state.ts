/** A missing or failed observation cannot establish an incident-free system. */
export function eventDataState(response: any): { available: boolean; label: string; degraded?: boolean } {
  const available = response?.success === true && response?.data != null;
  const degraded = available && response?.quality === "degraded";
  return {
    available,
    label: degraded
      ? "Đang dùng dữ liệu dự phòng; trạng thái Zabbix chưa đầy đủ"
      : available ? "Theo bộ lọc hiện tại" : response?.error || (response ? "Chưa có dữ liệu sự cố" : "Đang tải dữ liệu sự cố"),
    ...(degraded ? { degraded: true } : {}),
  };
}

/** Controller totals also include wired clients and overlap with the AP counts. */
export function wifiClientCount(targets: { kind: string; quality: string; metadata: any }[]) {
  let count: number | null = null;
  for (const target of targets) {
    const clients = target.metadata?.metrics?.["clients.count"];
    if (target.kind === "ap" && target.quality === "fresh" && Number.isFinite(clients))
      count = (count ?? 0) + clients;
  }
  return count;
}

export function chartRequest(tab: string, chosen: string, availability: string[], services: string[]) {
  if (!chosen || (tab !== "overview" && tab !== "resources")) return null;
  const overview = tab === "overview";
  const metrics = ["cpu.percent", "memory.percent", "rx.bytes_sec", "tx.bytes_sec",
    overview ? "clients.count" : "disk.percent"];
  const ids = new Set([chosen]);
  const series = metrics.map(metric => `${chosen}:${metric}`);
  const query = new URLSearchParams();
  if (overview) {
    query.set("slaTargetId", chosen);
    metrics.push("available", "response.ms");
    for (const id of Array.from(new Set([chosen, ...availability])).slice(0, 8)) {
      ids.add(id);
      series.push(`${id}:available`);
    }
    for (const id of services.slice(0, 3)) {
      ids.add(id);
      series.push(`${id}:response.ms`);
    }
  }
  query.set("targetIds", Array.from(ids).join(","));
  query.set("metrics", metrics.join(","));
  query.set("series", series.join(","));
  return query;
}
