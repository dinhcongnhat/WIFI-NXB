import {readPinnedMikrotikSnapshot} from '@/lib/network/mikrotik-ssh-readonly';
import {apOperations} from './operations';
import {collectDhcpOperations,collectWorkerOperations,collectCertificateOperations} from './operations-collector';
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { resolveConnection } from "@/lib/network/connections";
import { UnifiClient } from "@/lib/unifi";
import { MikrotikClient } from "@/lib/mikrotik";
import {
  counterRate,
  dataQuality,
  finite,
  mapLimited,
  percentUsed,
  withLease,
} from "./core";
import { drainLogs, enqueueLog, redactLog } from "./logs";
import { runRetention } from "./retention";
import { tailSyslog } from "./syslog";
import { collectPortalAccess } from "./portal-access";
import { tailWafAudit } from "./waf-audit";
import { checkS3Health } from "@/lib/minio";
import { zabbix } from "./zabbix";
export interface Observation {
  key: string;
  name: string;
  kind: string;
  connectionId?: string;
  siteId?: string;
  deviceId?: string;
  metrics: Record<string, number | undefined>;
  metadata?: Record<string, any>;
  status?: string;
}
export function parseUptime(value: string | undefined) {
  if (!value) return undefined;
  let seconds = 0,
    matched = false;
  for (const part of Array.from(value.matchAll(/(\d+)(w|d|h|m|s)/g))) {
    matched = true;
    seconds +=
      Number(part[1]) *
      ((
        { w: 604800, d: 86400, h: 3600, m: 60, s: 1 } as Record<string, number>
      )[part[2]] || 0);
  }
  if (matched) return seconds;
  const clock = value.match(/^(\d+):(\d+):(\d+)$/);
  return clock
    ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
    : undefined;
}
async function rate(key: string, value: unknown, at: number, boot?: string) {
  const n = finite(value);
  if (n === undefined) return undefined;
  const previous = await redis.get(`monitor:counter:${key}`);
  const result = counterRate(
    previous ? JSON.parse(previous) : null,
    n,
    at,
    boot,
  );
  await redis.set(
    `monitor:counter:${key}`,
    JSON.stringify({ value: n, at, boot }),
    "EX",
    300,
  );
  return result ?? undefined;
}
type PushBatch = { keys: string[]; samples: Parameters<typeof zabbix.push>[0] };

async function recordPushError(error: unknown, keys: string[]) {
  for (const key of keys) zabbix.forget?.(key);
  await redis.set(
    "monitor:zabbix:error",
    JSON.stringify({
      at: Date.now(),
      message: error instanceof Error ? error.message : "Unavailable",
    }),
    "EX",
    300,
  );
}

async function flushSamples(batch: PushBatch, assertLease: () => void) {
  if (!batch.samples.length) return;
  assertLease();
  const samples = batch.samples.splice(0);
  const keys = batch.keys.splice(0);
  try {
    await zabbix.push(samples);
  } catch (error) {
    // A batch can have partial successes. Never replay accepted observations.
    await recordPushError(error, keys);
  }
}

export async function saveObservation(
  observation: Observation,
  assertLease = () => {},
  batch?: PushBatch,
) {
  assertLease();
  const { metrics, metadata: rawMetadata = {}, ...identity } = observation;
  const metadata = redactLog(rawMetadata);
  const now = new Date();
  const target = await prisma.monitoringTarget.upsert({
    where: { key: identity.key },
    create: {
      ...identity,
      status: identity.status || "online",
      lastSeenAt: now,
      metadata: {
        ...metadata,
        source: "collector",
        metrics,
        observedAt: now.toISOString(),
      },
    },
    update: {
      ...identity,
      status: identity.status || "online",
      lastSeenAt: now,
      metadata: {
        ...metadata,
        source: "collector",
        metrics,
        observedAt: now.toISOString(),
      },
    },
  });
  try {
    const pipeline = redis.pipeline();
    const ids = new Set([identity.key, target.id]);
    for (const [metricKey, metricVal] of Object.entries(metrics)) {
      const n = finite(metricVal);
      if (n === undefined) continue;
      const point = JSON.stringify({ at: now.getTime(), value: n });
      for (const id of ids) {
        const key = `monitor:ts:${id}:${metricKey}`;
        pipeline.lpush(key, point).ltrim(key, 0, 300).expire(key, 172800);
      }
    }
    await pipeline.exec();
  } catch {}

  try {
    const hasNumericMetrics = Object.values(metrics).some(
      (value) => finite(value) !== undefined,
    );
    if (
      hasNumericMetrics &&
      process.env.ZABBIX_API_URL &&
      process.env.ZABBIX_API_TOKEN
    ) {
      assertLease();
      const { hostid, items } = await zabbix.provision(
        identity.key,
        identity.name,
        metrics,
      );
      if (target.zabbixHostId !== hostid) {
        await prisma.monitoringTarget.update({
          where: { id: target.id },
          data: { zabbixHostId: hostid },
        });
      }
      const pending: PushBatch = batch ?? { keys: [], samples: [] };
      pending.keys.push(identity.key);
      for (const item of items) {
        const value = finite(metrics[item.key_]);
        if (value !== undefined)
          pending.samples.push({ itemid: item.itemid, value, clock: Math.floor(now.getTime() / 1000) });
      }
      if (!batch || pending.keys.length >= 16) await flushSamples(pending, assertLease);
    }
  } catch (error) {
    await recordPushError(error, [identity.key]);
  }
}
async function markSourceFailure(connectionId: string, error: unknown) {
  // Keep the last observation to render stale values; source failure is separate from device offline.
  const reason = String(redactLog(error instanceof Error ? error.message : "Unavailable")).slice(0, 160);
  const targets = await prisma.monitoringTarget.findMany({
    where: { connectionId, status: { not: "retired" } },
  });
  for (const target of targets)
    await prisma.monitoringTarget.update({
      where: { id: target.id },
      data: {
        status: "source-unavailable",
        metadata: {
          ...(target.metadata as any),
          sourceError: reason || "Connection collection failed",
          sourceFailedAt: new Date().toISOString(),
        },
      },
    });
  // One log per failing source every 15 minutes; the dashboard shows the live reason.
  if ((await redis.set(`monitor:source-failure:${connectionId}`, "1", "EX", 900, "NX")) === "OK")
    await enqueueLog({
      source: "collector",
      severity: "error",
      message: "Network source collection failed",
      connectionId,
      metadata: { error, reason },
    });
}
/** Targets unseen for MONITOR_RETIRE_DAYS stop counting and their Zabbix hosts are disabled. */
async function retireStaleTargets(assertLease: () => void) {
  if ((await redis.set("monitor:retire:gate", "1", "EX", 3600, "NX")) !== "OK") return;
  const days = Math.max(1, Number(process.env.MONITOR_RETIRE_DAYS || 7));
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const stale = await prisma.monitoringTarget.findMany({
    where: {
      status: { not: "retired" },
      NOT: { key: { startsWith: "external." } },
      OR: [{ lastSeenAt: { lt: cutoff } }, { lastSeenAt: null, createdAt: { lt: cutoff } }],
    },
  });
  for (const target of stale) {
    assertLease();
    if (target.zabbixHostId && process.env.ZABBIX_API_URL && process.env.ZABBIX_API_TOKEN)
      await zabbix.disableHost(target.zabbixHostId).catch(() => undefined);
    await prisma.monitoringTarget.update({
      where: { id: target.id },
      data: { status: "retired", metadata: { ...(target.metadata as any), retiredAt: new Date().toISOString() } },
    });
  }
  if (stale.length)
    await enqueueLog({ source: "collector", severity: "info", message: `Retired ${stale.length} monitoring targets not seen for ${days} days` });
}
async function collectConnection(
  id: string,
  provider: string,
  assertLease: () => void,
) {
  const c = await resolveConnection(
      provider as "UNIFI" | "MIKROTIK",
      undefined,
      id,
    ),
    at = Date.now();
  if (provider === "MIKROTIK") {
    if(c.config.sshOnly===true){
      const snapshot=await readPinnedMikrotikSnapshot(c,['/system/resource','/system/identity','/interface','/interface/bridge','/interface/bridge/port'],10000,'background');
      const resources=snapshot['/system/resource']??[];if(resources.length!==1)throw Error('Switch resource evidence unavailable');
      const resource=resources[0],interfaces=snapshot['/interface']??[];
      const metric=(value:unknown)=>value!==undefined&&value!==null&&value!==''?finite(Number(value)):undefined;
      const metrics:Record<string,number|undefined>={available:1,'cpu.percent':metric(resource['cpu-load']),'memory.percent':percentUsed(metric(resource['free-memory']),metric(resource['total-memory'])),'memory.total.bytes':metric(resource['total-memory']),'uptime.seconds':parseUptime(String(resource.uptime||''))};
      for(const iface of interfaces){const id=String(iface['.id']||iface.name||'').replace(/[^a-zA-Z0-9_.-]/g,'_');if(!id)continue;const prefix=`interface.${id}`;
       metrics[`${prefix}.rx.bytes_sec`]=await rate(`${c.id}:${id}:rx`,metric(iface['rx-byte']),at);
       metrics[`${prefix}.tx.bytes_sec`]=await rate(`${c.id}:${id}:tx`,metric(iface['tx-byte']),at);
       if(iface.running===true||iface.running==='true')metrics[`${prefix}.running`]=1;else if(iface.running===false||iface.running==='false')metrics[`${prefix}.running`]=0;
      }
      await saveObservation({key:`mikrotik.${id}`,name:String(snapshot['/system/identity']?.[0]?.name||c.name),kind:'switch',connectionId:id,deviceId:id,metrics,metadata:{provider,deviceRole:c.config.deviceRole,transport:'pinned-ssh',model:resource['board-name'],version:resource.version,interfaces:interfaces.map(row=>({id:row['.id'],name:row.name,running:row.running,type:row.type})),dhcpSnooping:(snapshot['/interface/bridge']??[]).map(row=>({name:row.name,enabled:row['dhcp-snooping']===true||row['dhcp-snooping']==='true'})),trustedPorts:(snapshot['/interface/bridge/port']??[]).filter(row=>row.trusted===true||row.trusted==='true').map(row=>String(row.interface))}},assertLease);
      return;
    }
    const client = new MikrotikClient({
      host: c.baseUrl,
      username: c.username || "",
      password: c.credentials.password || "",
      allowInsecure: c.config.allowInsecure === true,
    });
    const [resource, identity, interfaces] = await Promise.all([
      client.getSystemResource(),
      client.getSystemIdentity(),
      client.getInterfaces(),
    ]);
    if (!resource) throw new Error("Router resource endpoint unavailable");
    await collectDhcpOperations(client,id,observation=>saveObservation(observation,assertLease),{
      alertExpected:c.config.dhcpAlertExpected===true||['core-switch','access-switch'].includes(String(c.config.deviceRole||'')),
    });
    const metrics: Record<string, number | undefined> = {
      available: 1,
      "cpu.percent": finite(resource.cpuLoad),
      "memory.percent": percentUsed(resource.freeMemory, resource.totalMemory),
      "memory.total.bytes": finite(resource.totalMemory),
      "disk.percent": percentUsed(
        resource.freeHddSpace,
        resource.totalHddSpace,
      ),
      "uptime.seconds": parseUptime(resource.uptime),
    };
    for (const iface of interfaces) {
      const prefix = `interface.${iface.id.replace(/[^a-zA-Z0-9_.-]/g, "_")}`;
      metrics[`${prefix}.rx.bytes_sec`] = await rate(
        `${id}:${iface.id}:rx`,
        iface.rxByte,
        at,
        iface.lastLinkUpTime,
      );
      metrics[`${prefix}.tx.bytes_sec`] = await rate(
        `${id}:${iface.id}:tx`,
        iface.txByte,
        at,
        iface.lastLinkUpTime,
      );
      metrics[`${prefix}.running`] = iface.running ? 1 : 0;
    }
    await saveObservation(
      {
        key: `mikrotik.${id}`,
        name: identity?.name || c.name,
        kind: c.config.deviceRole === "core-switch" || c.config.deviceRole === "access-switch" ? "switch" : "router",
        connectionId: id,
        deviceId: id,
        metrics,
        metadata: {
          provider,
          deviceRole:c.config.deviceRole||"router",
          location:c.config.location,
          model: resource.boardName||c.config.model,
          version: resource.version,
          interfaces: interfaces.map((i) => ({
            id: i.id,
            name: i.name,
            running: i.running,
            type: i.type,
          })),
          snmp: c.config.snmpHostId ? "externally-managed" : "unconfigured",
          capabilities: {
            cpu: metrics["cpu.percent"] !== undefined,
            memory: metrics["memory.percent"] !== undefined,
          },
        },
      },
      assertLease,
    );
  } else {
    const sites = Array.isArray(c.config.sites)
      ? c.config.sites.map(String)
      : [String(c.config.site || "default")];
    for (const siteId of sites) {
      const client = new UnifiClient({
        controllerUrl: c.baseUrl,
        username: c.username || "",
        password: c.credentials.password || "",
        site: siteId,
        apiKey: c.credentials.apiKey,
        version: c.version,
        apiMode:
          c.config.apiMode === "legacy"
            ? "legacy"
            : c.config.apiMode === "official"
              ? "official"
              : undefined,
        apiPrefix:
          typeof c.config.apiPrefix === "string"
            ? c.config.apiPrefix
            : undefined,
        rejectUnauthorized: c.config.allowInsecure !== true,
      });
      await client.login();
      const devices = await client.getDevices();
      const sampledAt = Date.now();
      // Devices are still valid if client telemetry is unsupported; expose that capability separately.
      let clients: any[] | null = null;
      try {
        clients = await client.getClients();
      } catch {}
      await saveObservation(
        {
          key: `unifi.${id}.${siteId}`,
          name: `${c.name} / ${siteId}`,
          kind: "controller",
          connectionId: id,
          siteId,
          metrics: {
            available: 1,
            "devices.count": devices.length,
            ...(clients ? { "clients.count": clients.length } : {}),
          },
          metadata: {
            provider,
            clientsAvailable: clients !== null,
            snmp: "unconfigured",
          },
        },
        assertLease,
      );
      const byAp = new Map<string, any[]>();
      for (const client of clients ?? []) {
        const mac = (client.apMac || client.ap_mac)?.toLowerCase();
        if (!mac) continue;
        if (!byAp.has(mac)) byAp.set(mac, []);
        byAp.get(mac)!.push(client);
      }
      const batch: PushBatch = { keys: [], samples: [] };
      try {
        for (const device of devices as any[]) {
          const deviceId = String(device._id || device.mac || "");
          if (!deviceId) continue;
          const available =
            ["online", "connected"].includes(device.status) || device.state === 1
              ? 1
              : ["offline", "disconnected"].includes(device.status) ||
                  device.state === 0
                ? 0
                : undefined;
          const metrics: Record<string, number | undefined> = {
            ...apOperations(device),
            available: available,
            "cpu.percent": finite(device.cpuUsage ?? device.system_stats?.cpu),
            "memory.percent": finite(device.memUsage ?? device.system_stats?.mem),
            "uptime.seconds": finite(device.uptime),
            "rx.bytes_sec": await rate(
              `${id}:${deviceId}:rx`,
              device.rxBytes ?? device.rx_bytes,
              sampledAt,
            ),
            "tx.bytes_sec": await rate(
              `${id}:${deviceId}:tx`,
              device.txBytes ?? device.tx_bytes,
              sampledAt,
            ),
          };
          const ports = device.portTable || device.port_table || [],
            radios = device.radioTable || device.radio_table || [];
          const associated = clients && device.mac
            ? byAp.get(device.mac.toLowerCase()) ?? []
            : undefined;
          if (device.type === "uap" && associated)
            metrics["clients.count"] = associated.length;
          await saveObservation(
            {
              key: `unifi.${id}.${siteId}.${deviceId}`,
              name: device.name || device.mac,
              kind:
                device.type === "usw"
                  ? "switch"
                  : device.type === "uap"
                    ? "ap"
                    : "gateway",
              connectionId: id,
              siteId,
              deviceId,
              status:
                available === undefined
                  ? "unknown"
                  : available
                    ? "online"
                    : "offline",
              metrics,
              metadata: {
                provider,
                model: device.model,
                version: device.version,
                ip: device.ipAddress || device.ip,
                ports,
                radios,
                clients: associated?.map((c) => ({
                  mac: c.mac,
                  hostname: c.hostname,
                  signal: c.signal ?? c.rssi,
                  channel: c.channel,
                  radio: c.radio,
                  ssid: c.ssid,
                })),
                snmp: "unconfigured",
              },
            },
            assertLease,
            batch,
          );
        }
      } finally {
        await flushSamples(batch, assertLease);
      }
    }
  }
}
async function probe(
  key: string,
  name: string,
  url: string,
  assertLease: () => void,
) {
  const at = performance.now();
  let available = 0,
    status: number | undefined;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
      redirect: "error",
    });
    status = response.status;
    available = response.ok ? 1 : 0;
    await response.body?.cancel();
  } catch {}
  return saveObservation(
    {
      key,
      name,
      kind: "service",
      metrics: { available, "response.ms": performance.now() - at },
      status: available ? "online" : "offline",
      metadata: { url: new URL(url).origin, httpStatus: status },
    },
    assertLease,
  );
}
export async function collectOnce() {
  return withLease(redis, "monitor:collector:lease", async (assertLease) => {
    const started = Date.now(),
      errors: string[] = [];
    let zabbixVersion: string | undefined;
    try {
      const version = await zabbix.call<string>("apiinfo.version");
      zabbixVersion = version;
      if (!version.startsWith("7.")) throw new Error("Zabbix 7 required");
      await redis.del("monitor:zabbix:error");
    } catch (error) {
      errors.push("Zabbix unavailable");
      await redis.set(
        "monitor:zabbix:error",
        JSON.stringify({
          at: Date.now(),
          message: error instanceof Error ? error.message : "Unavailable",
        }),
        "EX",
        300,
      );
    }
    let managedAgent: Awaited<ReturnType<typeof zabbix.provisionAgentHost>> | undefined;
    if (process.env.MONITOR_AGENT_ENABLED !== "false")
      try {
        assertLease();
        const agent = await zabbix.provisionAgentHost();
        managedAgent = agent;
        const key = `external.${agent.hostid}`;
        await prisma.monitoringTarget.upsert({
          where: { key },
          create: {
            key,
            name: "Máy chủ ứng dụng",
            kind: "host",
            zabbixHostId: agent.hostid,
            metadata: { source: "zabbix-agent2", itemKeys: agent.itemKeys },
          },
          update: { zabbixHostId: agent.hostid },
        });
      } catch {
        errors.push("Không thể cấu hình nguồn Agent2 máy chủ");
      }
    const connections = await prisma.networkConnection.findMany({
      where: { provider: { in: ["UNIFI", "MIKROTIK"] } },
      select: { id: true, provider: true },
    });
    const results = await mapLimited(
      connections,
      Math.max(1, Math.min(8, Number(process.env.MONITOR_CONCURRENCY || 3))),
      async (c) => {
        try {
          await collectConnection(c.id, c.provider, assertLease);
        } catch (e) {
          await markSourceFailure(c.id, e);
          throw e;
        }
      },
    );
    errors.push(
      ...results
        .filter((r) => r.status === "rejected")
        .map(() => "Network collection failed"),
    );
    // The collector runs inside the backend; a separate "collector" process only exists in standalone mode.
    for (const mode of ["frontend", "backend", ...(process.env.APP_SERVER_MODE === "collector" ? ["collector"] : [])]) {
      const raw = await redis.get(`monitor:process:${mode}`);
      if (raw) {
        const snapshot = JSON.parse(raw);
        if (dataQuality(new Date(snapshot.at)) === "fresh") {
          try {
            await saveObservation(
              {
                key: `app.${mode}`,
                name: `Application ${mode}`,
                kind: "process",
                metrics: snapshot.metrics,
                metadata: {
                  pid: snapshot.pid,
                  source: "process.cpuUsage",
                  snapshotAt: snapshot.at,
                },
              },
              assertLease,
            );
          } catch {
            errors.push("Process history push failed");
          }
        } else errors.push(`${mode} process snapshot stale`);
      } else errors.push(`${mode} process snapshot missing`);
    }
    for (const [key, name, url] of [
      [
        "webui",
        "WebUI",
        process.env.MONITOR_WEBUI_URL || "http://127.0.0.1:3000/admin",
      ],
      [
        "backend",
        "Backend",
        process.env.MONITOR_BACKEND_URL ||
          "http://127.0.0.1:3001/api/monitor/health",
      ],
      ...(process.env.PORTAL_PUBLIC_URL
        ? [[
            "portal-public",
            "Portal công khai",
            `${process.env.PORTAL_PUBLIC_URL.replace(/\/$/, "")}/api/monitor/health`,
          ]]
        : []),
    ]) {
      try {
        await probe(`service.${key}`, name, url, assertLease);
      } catch {
        errors.push(`${name} collection failed`);
      }
    }
    for (const [key, name, check] of [
      ["postgres", "PostgreSQL", () => prisma.$queryRaw`SELECT 1`],
      ["redis", "Redis", () => redis.ping()],
      ["minio", "Lưu trữ S3 (VersityGW)", () => checkS3Health()],
    ] as const) {
      const at = performance.now();
      let available = 1;
      try {
        await check();
      } catch {
        available = 0;
      }
      try {
        await saveObservation(
          {
            key: `service.${key}`,
            name,
            kind: "service",
            metrics: { available, "response.ms": performance.now() - at },
            status: available ? "online" : "offline",
          },
          assertLease,
        );
      } catch {
        errors.push(`${name} history push failed`);
      }
    }
    try {
      await collectWorkerOperations(observation=>saveObservation(observation,assertLease));
      await collectCertificateOperations(observation=>saveObservation(observation,assertLease));
    } catch {
      errors.push("Operational health collection failed");
    }
    // Independent: a stuck queue drain must not also stop syslog ingestion (F-41573f0da9).
    try {
      await drainLogs();
    } catch {
      errors.push("Log ingest failed");
    }
    try {
      const syslog = await tailSyslog();
      if (!syslog.available) errors.push("Syslog not configured or missing");
    } catch {
      errors.push("Syslog ingest failed");
    }
    try {
      const access = await collectPortalAccess((observation) => saveObservation(observation, assertLease));
      if (!access.available) errors.push("Portal access log not mounted");
    } catch {
      errors.push("Portal access collection failed");
    }
    try {
      await tailWafAudit();
    } catch {
      errors.push("WAF audit ingest failed");
    }
    try {
      await retireStaleTargets(assertLease);
    } catch {
      errors.push("Target retirement failed");
    }
    if (process.env.ZABBIX_API_URL && process.env.ZABBIX_API_TOKEN && zabbixVersion && !zabbixVersion.includes('unavailable')) {
      const external = await prisma.monitoringTarget.findMany({
        where: { key: { startsWith: "external." } },
      });
      for (const target of external) {
        if (!target.zabbixHostId) continue;
        try {
          assertLease();
        const items = await zabbix.items(target.zabbixHostId);
        // Refresh legacy mappings only on the host managed by this collector.
        const mapping = managedAgent && target.key === `external.${managedAgent.hostid}`
          ? { ...(target.metadata as any)?.itemKeys, ...managedAgent.itemKeys }
          : (target.metadata as any)?.itemKeys || {};
        const metrics: Record<string, number> = {},
          metricSamples: Record<
            string,
            { quality: string; observedAt: string | null }
          > = {};
        const clocks: number[] = [];
        let missing = false,
          stale = false;
        for (const [metric, itemKey] of Object.entries(mapping)) {
          const item = items.find((i) => i.key_ === itemKey),
            value = finite(item?.lastvalue),
            clock = Number(item?.lastclock || 0) * 1000;
          const observedAt = clock > 0 ? new Date(clock) : null;
          const quality =
            value === undefined || !observedAt
              ? "missing"
              : dataQuality(observedAt);
          metricSamples[metric] = {
            quality,
            observedAt: observedAt?.toISOString() || null,
          };
          if (quality === "fresh") metrics[metric] = value!;
          if (quality === "missing") missing = true;
          else clocks.push(clock);
          if (quality === "stale") stale = true;
        }
        const lastSeenAt =
          !missing && clocks.length ? new Date(Math.min(...clocks)) : null;
        await prisma.monitoringTarget.update({
          where: { id: target.id },
          data: {
            status:
              missing || !clocks.length
                ? "unknown"
                : stale
                  ? "stale"
                  : "online",
            lastSeenAt,
            metadata: { ...(target.metadata as any), itemKeys: mapping, metrics, metricSamples },
          },
        });
      } catch {
        await prisma.monitoringTarget.update({
          where: { id: target.id },
          data: { status: "source-unavailable" },
        });
        errors.push("Agent2 host source unavailable");
      }
    }
  }
    const retainedAt = Number((await redis.get("monitor:retention:last")) || 0);
    if (Date.now() - retainedAt > 86400000) {
      try {
        await runRetention();
        await redis.set("monitor:retention:last", String(Date.now()));
      } catch {
        errors.push("Retention job failed");
      }
    }
    await redis.set(
      "monitor:collector:heartbeat",
      JSON.stringify({
        at: Date.now(),
        durationMs: Date.now() - started,
        errors,
        zabbixVersion,
        connections: connections.length,
      }),
      "EX",
      300,
    );
    return { errors };
  // 45 s (renewed every 15 s): a lease orphaned by a killed container expires well inside Zabbix's 120 s nodata window.
  }, Math.max(15_000, Number(process.env.MONITOR_LEASE_MS || 45_000)));
}
