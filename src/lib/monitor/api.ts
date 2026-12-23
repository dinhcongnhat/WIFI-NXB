import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { withPermission, getIdentity } from "@/lib/api-access";
import { recordAudit } from "@/lib/network/audit";
import {
  csvCell,
  dataQuality,
  fingerprint,
  timeRange,
  monitorWindow,
} from "./core";
import { zabbix } from "./zabbix";
import { metricSeries, METRICS } from "./metric-series";
export function targetWhere(
  req: NextRequest,
): Prisma.MonitoringTargetWhereInput {
  const q = req.nextUrl.searchParams;
  return {
    // Retired targets (unseen for MONITOR_RETIRE_DAYS) stay queryable but leave counts and charts.
    ...(q.get("includeRetired") === "1" ? {} : { status: { not: "retired" } }),
    ...(q.get("connectionId") ? { connectionId: q.get("connectionId")! } : {}),
    ...(q.get("siteId") ? { siteId: q.get("siteId")! } : {}),
    ...(q.get("deviceId") ? { OR: [
      { deviceId: q.get("deviceId")! },
      { deviceId: null, id: q.get("deviceId")! },
    ] } : {}),
  };
}
export async function cachedSource(
  key: string,
  load: () => Promise<unknown>,
  freshSeconds = 0,
  // Custom (end-anchored) windows are effectively unique per request: never persist them, so arbitrary
  // from/to values cannot create unbounded 24-hour Redis keys (F-efb4507f5e).
  customWindow = false,
) {
  if (freshSeconds > 0) {
    try {
      const raw = await redis.get(`monitor:cache:${key}`);
      if (raw) {
        const cached = JSON.parse(raw);
        if (
          Date.now() - new Date(cached.cachedAt).getTime() <
          freshSeconds * 1000
        )
          return {
            success: true,
            data: cached.data,
            quality: "fresh",
            source: "zabbix",
            cachedAt: cached.cachedAt,
          };
      }
    } catch {}
  }
  try {
    const data = await load();
    if (customWindow) return { success: true, data, quality: "fresh", source: "zabbix" };
    try {
      await redis.set(
        `monitor:cache:${key}`,
        JSON.stringify({ data, cachedAt: new Date().toISOString() }),
        "EX",
        86400,
      );
    } catch {}
    return { success: true, data, quality: "fresh", source: "zabbix" };
  } catch (error) {
    let cached: any = null;
    try {
      const raw = await redis.get(`monitor:cache:${key}`);
      if (raw) cached = JSON.parse(raw);
    } catch {}
    return {
      success: false,
      data: cached?.data ?? null,
      quality: cached ? "stale" : "unavailable",
      source: "zabbix",
      cachedAt: cached?.cachedAt,
      error: error instanceof Error ? error.message : "Nguồn dữ liệu tạm ngừng",
    };
  }
}
/** On-demand collection polls devices and writes state: monitor:edit, same-origin POST, 30 s cooldown (F-3f580bdb97). */
export const collectNow = withPermission("operate", async () => {
  let started = false;
  try {
    started = (await redis.set("monitor:manual-collect", "1", "EX", 30, "NX")) === "OK";
  } catch {}
  if (started) {
    try {
      const { collectOnce } = await import("./collector");
      await collectOnce();
    } catch {}
  }
  return NextResponse.json({ success: true, collected: started });
});
export const overview = withPermission("read", async (req: NextRequest) => {

  const where = targetWhere(req);
  const scoped = !!(where.connectionId || where.siteId || where.OR);
  const [targets, directory, connections] = await Promise.all([
    prisma.monitoringTarget.findMany({ where, orderBy: { name: "asc" } }),
    scoped ? prisma.monitoringTarget.findMany({
      where: { status: { not: "retired" } },
      select: {
        id: true, name: true, kind: true, connectionId: true, siteId: true,
        deviceId: true, status: true, lastSeenAt: true, metadata: true,
      },
      orderBy: { name: "asc" },
    }) : null,
    prisma.networkConnection.findMany({
      select: {
        id: true,
        name: true,
        provider: true,
        baseUrl: true,
        status: true,
        isDefault: true,
      },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    }),
  ]);

  const allTargets = directory ?? targets.filter(t => t.status !== "retired");
  const sites = Array.from(
    new Set(allTargets.map((t) => t.siteId).filter(Boolean) as string[]),
  );

  let heartbeat: any = null,
    zabbixError: any = null,
    worker: any = null,
    redisAvailable = true;
  try {
    const values = await redis.mget(
      "monitor:collector:heartbeat",
      "monitor:zabbix:error",
      "monitor:attendance:heartbeat",
    );
    [heartbeat, zabbixError, worker] = values.map((v) =>
      v ? JSON.parse(v) : null,
    );
  } catch {
    redisAvailable = false;
  }
  const quality = dataQuality(heartbeat ? new Date(heartbeat.at) : null);
  return NextResponse.json({
    success: true,
    data: {
      targets: targets.map((t) => ({
        ...t,
        quality: dataQuality(t.lastSeenAt),
      })),
      allTargets: allTargets.map((t) => ({
        id: t.id, name: t.name, kind: t.kind, connectionId: t.connectionId,
        siteId: t.siteId, deviceId: t.deviceId, status: t.status, lastSeenAt: t.lastSeenAt,
        metadata: { ip: (t.metadata as any)?.ip },
        quality: dataQuality(t.lastSeenAt),
      })),
      sites,
      // The stored status only changes on a manual "test"; live collection decides what is shown.
      connections: connections.map((c) => {
        const own = allTargets.filter((t) => t.connectionId === c.id);
        const fresh = own.some((t) => t.lastSeenAt && Date.now() - new Date(t.lastSeenAt).getTime() < 300_000);
        const failing = own.some((t) => t.status === "source-unavailable");
        return { ...c, status: fresh ? "online" : failing || !own.length ? (c.status === "online" ? "stale" : c.status) : c.status };
      }),
      collector: { ...heartbeat, quality },
      worker: {
        ...worker,
        quality: dataQuality(worker?.at ? new Date(worker.at) : null),
      },
      zabbix: {
        configured: !!(
          process.env.ZABBIX_API_URL && process.env.ZABBIX_API_TOKEN
        ),
        error: zabbixError,
      },
      redisAvailable,
      updatedAt: new Date().toISOString(),
    },
  });
});
export const targetsGet = withPermission("read", async (req: NextRequest) =>
  NextResponse.json({
    success: true,
    data: (
      await prisma.monitoringTarget.findMany({
        where: targetWhere(req),
        orderBy: { name: "asc" },
      })
    ).map((t) => ({ ...t, quality: dataQuality(t.lastSeenAt) })),
  }),
);
export const targetsPost = withPermission("admin", async (req: NextRequest) => {
  const body = await req.json();
  if (
    typeof body.hostId !== "string" ||
    !/^\d+$/.test(body.hostId) ||
    typeof body.name !== "string" ||
    !body.name.trim()
  )
    return NextResponse.json(
      { success: false, error: "Cần hostId Zabbix và tên đối tượng" },
      { status: 400 },
    );
  const hosts = await zabbix.call<any[]>("host.get", {
    hostids: [body.hostId],
    output: ["hostid", "name"],
  });
  if (!hosts.length)
    return NextResponse.json(
      { success: false, error: "Không truy cập được host Zabbix" },
      { status: 404 },
    );
  const items = await zabbix.items(body.hostId),
    mapping = body.itemKeys || {};
  if (
    Object.entries(mapping).some(
      ([metric, key]) =>
        ![
          "cpu.percent",
          "memory.percent",
          "disk.percent",
          "uptime.seconds",
        ].includes(metric) ||
        typeof key !== "string" ||
        !items.some((i) => i.key_ === key),
    )
  )
    return NextResponse.json(
      { success: false, error: "Ánh xạ chỉ số không hợp lệ" },
      { status: 400 },
    );
  const key = `external.${body.hostId}`;
  const target = await prisma.monitoringTarget.upsert({
    where: { key },
    create: {
      key,
      name: body.name,
      kind: "host",
      zabbixHostId: body.hostId,
      metadata: { source: "zabbix-agent2", itemKeys: mapping },
    },
    update: {
      name: body.name,
      zabbixHostId: body.hostId,
      metadata: { source: "zabbix-agent2", itemKeys: mapping },
    },
  });
  const actor = await getIdentity(req);
  await recordAudit({
    actorId: actor.id,
    actorName: actor.username,
    action: "monitor.target.map",
    deviceId: target.id,
    status: "verified",
    after: { hostId: body.hostId, itemKeys: mapping },
  });
  return NextResponse.json({ success: true, data: target });
});
export const metrics = withPermission("read", async (req: NextRequest) => {
  const id = req.nextUrl.searchParams.get("targetId"),
    metric = req.nextUrl.searchParams.get("metric") || "cpu.percent";
  if (!id)
    return NextResponse.json(
      { success: false, error: "Cần targetId" },
      { status: 400 },
    );
  const target = await prisma.monitoringTarget.findUnique({ where: { id } });
  if (!target)
    return NextResponse.json(
      { success: false, error: "Không tìm thấy đối tượng" },
      { status: 404 },
    );
  const window = monitorWindow(req.nextUrl.searchParams);
  if (window.error)
    return NextResponse.json(
      { success: false, error: window.error },
      { status: 400 },
    );
  const { seconds, end } = window;
  const result = await cachedSource(
    fingerprint({ id, metric, seconds, end }),
    async () => {
      if (!METRICS.includes(metric))
        throw new Error("Chỉ số không được hỗ trợ");
      return metricSeries(target, metric, seconds, undefined, end);
    },
    0,
    end !== undefined,
  );
  return NextResponse.json(result);
});
export const events = withPermission("read", async (req: NextRequest) => {
  const targets = await prisma.monitoringTarget.findMany({
    where: targetWhere(req),
  });
  const hostids = targets.map((t) => t.zabbixHostId).filter(Boolean);
  const window = monitorWindow(req.nextUrl.searchParams);
  if (window.error)
    return NextResponse.json(
      { success: false, error: window.error },
      { status: 400 },
    );
  const { seconds, end } = window;
  const now = Date.now();
  const windowEnd = end ?? now;
  const windowStart = windowEnd - seconds * 1000;

  if (hostids.length && process.env.ZABBIX_API_URL && process.env.ZABBIX_API_TOKEN) {
    try {
      const zabbixResult = await cachedSource(
        fingerprint({ events: hostids, seconds, end }),
        async () => {
          const params = {
            hostids,
            output: "extend",
            selectAcknowledges: "extend",
            selectHosts: ["hostid", "name"],
            sortfield: ["eventid"],
            sortorder: "DESC",
            limit: 200,
          };
          // Zabbix 7 problem.get rejects selectHosts; hosts are joined from event.get below.
          const { selectHosts: _hosts, ...problemParams } = params;
          const [problems, history] = await Promise.all([
            zabbix.call("problem.get", { ...problemParams, recent: true }).then(async (rows: any) => {
              if (!Array.isArray(rows) || !rows.length) return rows;
              const events = await zabbix.call("event.get", {
                eventids: rows.map((row: any) => row.eventid),
                output: ["eventid"],
                selectHosts: ["hostid", "name"],
              });
              const hosts = new Map(
                (Array.isArray(events) ? events : []).map((e: any) => [e.eventid, e.hosts]),
              );
              return rows.map((row: any) => ({ ...row, hosts: hosts.get(row.eventid) || [] }));
            }),
            zabbix.call("event.get", {
              ...params,
              time_from: Math.floor(windowStart / 1000),
              ...(end === undefined ? {} : { time_till: Math.floor(end / 1000) }),
              source: 0,
              object: 0,
              value: 1,
            }),
          ]);
          return {
            problems: Array.isArray(problems) ? problems.filter(e => Number.isFinite(Number(e.clock)) && Number(e.clock) * 1000 <= windowEnd) : [],
            history: Array.isArray(history) ? history.filter(e => Number.isFinite(Number(e.clock)) && Number(e.clock) * 1000 >= windowStart && Number(e.clock) * 1000 <= windowEnd) : [],
            stateAsOf: "current",
            stateNote: "Trạng thái hiện tại, không phải ảnh chụp lịch sử của khoảng thời gian đã chọn.",
          };
        },
        15,
        end !== undefined,
      );
      if (zabbixResult.success && zabbixResult.data) {
        return NextResponse.json(zabbixResult);
      }
    } catch {}
  }

  // Synthesize anomalies from local targets and operational logs
  const syntheticProblems: any[] = [];
  const syntheticHistory: any[] = [];

  for (const t of targets) {
    const meta: any = t.metadata || {};
    const lastSeen = t.lastSeenAt ? new Date(t.lastSeenAt).getTime() : 0;
    // A failed polling source and an old sample prove that monitoring is stale,
    // not that the managed device itself is offline. Keep those states separate.
    const isOffline = t.status === "offline";

    if (isOffline) {
      const clock = Math.floor((lastSeen || now - 60000) / 1000);
      if (clock * 1000 >= windowStart && clock * 1000 <= windowEnd) {
        syntheticProblems.push({
          eventid: `offline_${t.id}`,
          name: `Thiết bị ${t.name} (${t.kind.toUpperCase()}) mất kết nối hoặc ngoại tuyến`,
          severity: "4",
          clock: String(clock),
          r_clock: "0",
          acknowledged: "0",
          acknowledges: [],
          hosts: [{ hostid: t.zabbixHostId || t.id, name: t.name }],
        });
      }
    }

    const isFreshOnlineSample =
      t.status === "online" &&
      lastSeen > 0 &&
      now - lastSeen >= 0 &&
      now - lastSeen <= 95000;
    const cpu = meta?.metrics?.["cpu.percent"];
    if (isFreshOnlineSample && typeof cpu === "number" && cpu > 80 && now >= windowStart && now <= windowEnd) {
      const clock = Math.floor(now / 1000);
      syntheticProblems.push({
        eventid: `cpu_${t.id}`,
        name: `Cảnh báo tải CPU cao trên ${t.name} (${cpu.toFixed(1)}%)`,
        severity: cpu > 90 ? "4" : "3",
        clock: String(clock),
        r_clock: "0",
        acknowledged: "0",
        acknowledges: [],
        hosts: [{ hostid: t.zabbixHostId || t.id, name: t.name }],
      });
    }

    const mem = meta?.metrics?.["memory.percent"];
    if (isFreshOnlineSample && typeof mem === "number" && mem > 85 && now >= windowStart && now <= windowEnd) {
      const clock = Math.floor(now / 1000);
      syntheticProblems.push({
        eventid: `mem_${t.id}`,
        name: `Cảnh báo bộ nhớ cao trên ${t.name} (${mem.toFixed(1)}%)`,
        severity: "3",
        clock: String(clock),
        r_clock: "0",
        acknowledged: "0",
        acknowledges: [],
        hosts: [{ hostid: t.zabbixHostId || t.id, name: t.name }],
      });
    }
  }

  try {
    const errorLogs = await prisma.operationalLog.findMany({
      where: {
        occurredAt: { gte: new Date(windowStart), lte: new Date(windowEnd) },
        severity: { in: ["error", "warning"] },
      },
      take: 50,
      orderBy: { occurredAt: "desc" },
    });
    for (const log of errorLogs) {
      const clock = Math.floor(new Date(log.occurredAt).getTime() / 1000);
      const isErr = log.severity === "error";
      syntheticHistory.push({
        eventid: `log_${log.id}`,
        name: `[${log.source.toUpperCase()}] ${log.message}`,
        severity: isErr ? "4" : "2",
        clock: String(clock),
        r_clock: String(clock + 300),
        acknowledged: "0",
        acknowledges: [],
        hosts: [{ hostid: log.deviceId || "system", name: log.source }],
      });
    }
  } catch {}

  return NextResponse.json({
    success: true,
    data: {
      problems: syntheticProblems,
      history: [...syntheticProblems, ...syntheticHistory],
      stateAsOf: "current",
      stateNote: "Zabbix API không khả dụng; đang dùng dữ liệu cục bộ gần nhất. Lịch sử và trạng thái sự cố từ Zabbix chưa đầy đủ; dữ liệu cũ hoặc mất nguồn không được tính thành thiết bị ngoại tuyến.",
    },
    quality: "degraded",
    source: "local-fallback",
  });
});
export const acknowledge = withPermission(
  "operate",
  async (req: NextRequest, context: any) => {
    const id = context?.params?.id;
    if (!/^\d+$/.test(id || ""))
      return NextResponse.json(
        { success: false, error: "ID sự kiện không hợp lệ" },
        { status: 400 },
      );
    const body = await req.json();
    const message =
      typeof body.message === "string"
        ? body.message.trim().slice(0, 2000)
        : "";
    if (!message)
      return NextResponse.json(
        { success: false, error: "Cần ghi chú xác nhận" },
        { status: 400 },
      );
    const actor = await getIdentity(req);
    const event = await zabbix.call<any[]>("event.get", {
      eventids: [id],
      output: ["eventid"],
      selectHosts: ["hostid"],
    });
    if (!event.length)
      return NextResponse.json(
        { success: false, error: "Không truy cập được sự kiện" },
        { status: 404 },
      );
    const managed = await prisma.monitoringTarget.count({
      where: { zabbixHostId: { in: event[0].hosts.map((h: any) => h.hostid) } },
    });
    if (!managed)
      return NextResponse.json(
        { success: false, error: "Sự kiện không thuộc đối tượng được quản lý" },
        { status: 403 },
      );
    await zabbix.call("event.acknowledge", {
      eventids: [id],
      action: 6,
      message: `${actor.username}: ${message}`,
    });
    await recordAudit({
      actorId: actor.id,
      actorName: actor.username,
      action: "monitor.event.acknowledge",
      deviceId: id,
      status: "verified",
      after: { message },
    });
    return NextResponse.json({ success: true });
  },
);
export const logs = withPermission("read", async (req: NextRequest) => {
  const q = req.nextUrl.searchParams,
    cursor = q.get("cursor"),
    window = monitorWindow(q);
  if (window.error)
    return NextResponse.json(
      { success: false, error: window.error },
      { status: 400 },
    );
  const { seconds, end } = window;
  const source = q.get("source") || "";
  const severity = q.get("severity") || "";
  const search = (q.get("search") || "").trim().slice(0, 200);
  const connectionId = q.get("connectionId") || "";
  const deviceId = q.get("deviceId") || "";
  const fromDate = new Date((end ?? Date.now()) - seconds * 1000);
  const toDate = end === undefined ? undefined : new Date(end);
  const where: Prisma.OperationalLogWhereInput = {
    occurredAt: {
      gte: fromDate,
      ...(toDate ? { lte: toDate } : {}),
    },
    ...(source ? { source } : {}),
    ...(severity ? { severity } : {}),
    ...(search
      ? {
          message: {
            contains: search,
            mode: "insensitive",
          },
        }
      : {}),
    ...(connectionId ? { connectionId } : {}),
    ...(deviceId ? { deviceId } : {}),
  };
  if (cursor && !/^(?:audit:)?[a-zA-Z0-9-]{1,100}$/.test(cursor))
    return NextResponse.json(
      { success: false, error: "Con trỏ phân trang không hợp lệ" },
      { status: 400 },
    );
  const csv = q.get("format") === "csv",
    take = csv ? 5000 : 100;
  const includeAudit = (!source || source === "application") && typeof prisma.auditLog?.findMany === "function";
  const auditWhere: Prisma.AuditLogWhereInput | null = includeAudit
    ? {
        createdAt: { gte: fromDate, ...(toDate ? { lte: toDate } : {}) },
        ...(connectionId ? { connectionId } : {}),
        ...(deviceId ? { deviceId } : {}),
        ...(severity === "error"
          ? { status: "failed" }
          : severity === "info"
            ? { status: { not: "failed" } }
            : severity
              ? { id: "__none__" }
              : {}),
        ...(search
          ? {
              OR: [
                { action: { contains: search, mode: "insensitive" } },
                { actorName: { contains: search, mode: "insensitive" } },
                { status: { contains: search, mode: "insensitive" } },
                { deviceId: { contains: search, mode: "insensitive" } },
                { error: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      }
    : null;

  const isAuditCursor = Boolean(cursor?.startsWith("audit:"));
  const [opRows, auditRows] = await Promise.all([
    isAuditCursor
      ? Promise.resolve([])
      : prisma.operationalLog.findMany({
          where,
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          take: take + 1,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        }),
    auditWhere && (!cursor || isAuditCursor)
      ? prisma.auditLog.findMany({
          where: auditWhere,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: take + 1,
          ...(isAuditCursor ? { cursor: { id: cursor!.slice(6) }, skip: 1 } : {}),
        })
      : Promise.resolve([]),
  ]);

  const mappedAudit = auditRows.map((a) => ({
    id: `audit:${a.id}`,
    occurredAt: a.createdAt,
    source: "application",
    severity: a.status === "failed" ? "error" : "info",
    message: `[Audit] ${a.action} · ${a.actorName} (${a.status})${a.error ? ` — ${a.error}` : ""}`,
    connectionId: a.connectionId,
    deviceId: a.deviceId,
    metadata: {
      auditId: a.id,
      actorId: a.actorId,
      actorName: a.actorName,
      action: a.action,
      status: a.status,
      before: a.before,
      after: a.after,
      error: a.error,
    },
  }));

  const combined = [...opRows, ...mappedAudit].sort(
    (a, b) =>
      b.occurredAt.getTime() - a.occurredAt.getTime() ||
      b.id.localeCompare(a.id),
  );
  const data = combined.slice(0, take),
    nextCursor = combined.length > take ? data.at(-1)!.id : null;
  if (csv) {
    const content = [
      ["time", "source", "severity", "message", "device"]
        .map(csvCell)
        .join(","),
      ...data.map((r) =>
        [
          r.occurredAt.toISOString(),
          r.source,
          r.severity,
          r.message,
          r.deviceId,
        ]
          .map(csvCell)
          .join(","),
      ),
    ].join("\r\n");
    return new Response(content, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="monitor-logs.csv"',
        "X-Next-Cursor": nextCursor || "",
      },
    });
  }
  return NextResponse.json({ success: true, data, nextCursor });
});
