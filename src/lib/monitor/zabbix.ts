import { createHash } from "node:crypto";
import { finite } from "./core";
export interface ZabbixItem {
  itemid: string;
  key_: string;
  name: string;
  value_type: string;
  lastvalue?: string;
  lastclock?: string;
  units?: string;
}
export interface HistoryPoint {
  clock: string;
  value: string;
  itemid: string;
}
export class ZabbixClient {
  private sequence = 0;
  constructor(
    private endpoint = process.env.ZABBIX_API_URL || "",
    private token = process.env.ZABBIX_API_TOKEN || "",
    private transport: typeof fetch = fetch,
  ) {}
  async call<T = any>(method: string, params: unknown = {}): Promise<T> {
    if (!this.endpoint || (method !== "apiinfo.version" && !this.token))
      throw new Error("Zabbix is not configured");
    const response = await this.transport(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json-rpc",
        ...(method === "apiinfo.version"
          ? {}
          : { Authorization: `Bearer ${this.token}` }),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++this.sequence,
        method,
        params,
      }),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Zabbix HTTP ${response.status}`);
    const body = await response.json();
    if (body.error)
      throw new Error(
        `Zabbix ${method}: ${body.error.message} (${body.error.code})`,
      );
    if (!Object.prototype.hasOwnProperty.call(body, "result"))
      throw new Error("Invalid Zabbix response");
    return body.result;
  }
  async push(
    data: { itemid: string; value: number; clock: number; ns?: number }[],
  ) {
    if (!data.length) return;
    const result = await this.call<{
      data: { itemid: string | number; error?: string }[];
    }>("history.push", data);
    if (
      !Array.isArray(result.data) ||
      result.data.length !== data.length ||
      result.data.some((row) => row.error)
    )
      throw new Error("Zabbix rejected one or more metric samples");
    const expected = new Map<string, number>();
    for (const row of data)
      expected.set(
        String(row.itemid),
        (expected.get(String(row.itemid)) || 0) + 1,
      );
    for (const row of result.data) {
      const id = String(row.itemid),
        remaining = expected.get(id) || 0;
      if (!remaining) throw new Error("Zabbix push returned mismatched items");
      expected.set(id, remaining - 1);
    }
  }
  private provisioning: Promise<unknown> = Promise.resolve();
  private readonly ttl = Math.max(0, Number(process.env.MONITOR_PROVISION_CACHE_SECONDS ?? 600)) * 1000;
  private provisioned = new Map<string, {
    at: number;
    name: string;
    keys: Set<string>;
    value: Promise<{ hostid: string; items: ZabbixItem[] }>;
  }>();
  provision(
    key: string,
    name: string,
    metrics: Record<string, number | undefined>,
  ) {
    const cached = this.provisioned.get(key);
    const keys = Object.keys(metrics).filter(k => finite(metrics[k]) !== undefined);
    // A reset counter can miss one poll. Reconcile only new metrics or expired entries.
    if (cached && cached.name === name && Date.now() - cached.at < this.ttl &&
        keys.every(k => cached.keys.has(k))) return cached.value;
    const pending = this.provisioning.then(() =>
      this.provisionNow(key, name, metrics),
    );
    this.provisioning = pending.catch(() => {});
    this.provisioned.set(key, { at: Date.now(), name, keys: new Set(keys), value: pending });
    pending.catch(() => {
      if (this.provisioned.get(key)?.value === pending) this.forget(key);
    });
    return pending;
  }
  /** Drop a cached provision so the next observation reconciles the host again. */
  forget(key: string) {
    this.provisioned.delete(key);
  }
  private template?: { groupid: string; templateid: string; at: number };

  // Called under the provisioning queue, once per template refresh, not once per AP.
  private async collectorTemplate() {
    if (this.template && Date.now() - this.template.at < this.ttl) return this.template;
    let groups = await this.call<any[]>("hostgroup.get", {
      filter: { name: ["WiFi Marketing"] },
    });
    if (!groups.length) {
      const result = await this.call("hostgroup.create", {
        name: "WiFi Marketing",
      });
      groups = [{ groupid: result.groupids[0] }];
    }
    let templateGroups = await this.call<any[]>("templategroup.get", {
      filter: { name: ["WiFi Marketing"] },
    });
    if (!templateGroups.length) {
      const result = await this.call("templategroup.create", {
        name: "WiFi Marketing",
      });
      templateGroups = [{ groupid: result.groupids[0] }];
    }
    const templateName = "WiFi Marketing collector";
    let templates = await this.call<any[]>("template.get", {
      filter: { host: [templateName] },
    });
    if (!templates.length) {
      const result = await this.call("template.create", {
        host: templateName,
        groups: [{ groupid: templateGroups[0].groupid }],
      });
      templates = [{ templateid: result.templateids[0] }];
    }
    // Common template metrics are inherited by every managed target; absent metrics remain unsupported/missing.
    const templateItems = await this.items(templates[0].templateid, false);
    for (const metric of [
      "cpu.percent",
      "memory.percent",
      "uptime.seconds",
      "available",
    ])
      if (!templateItems.some((i) => i.key_ === metric))
        await this.call("item.create", {
          hostid: templates[0].templateid,
          name: metric,
          key_: metric,
          type: 2,
          value_type: 0,
          delay: "0",
          history: "30d",
          trends: "365d",
          units: metric.endsWith("percent") ? "%" : "",
        });
    this.template = { groupid: groups[0].groupid, templateid: templates[0].templateid, at: Date.now() };
    return this.template;
  }

  private async provisionNow(
    key: string,
    name: string,
    metrics: Record<string, number | undefined>,
  ) {
    const host = `wifi.${key.replace(/[^a-zA-Z0-9_.-]/g, "_")}`;
    const visibleName = `${name.trim().slice(0, 104)} [${createHash("sha256")
      .update(key)
      .digest("hex")
      .slice(0, 10)}]`;
    const { groupid, templateid } = await this.collectorTemplate();
    let hosts = await this.call<any[]>("host.get", {
      filter: { host: [host] },
      output: ["hostid", "status"],
    });
    if (!hosts.length) {
      const result = await this.call("host.create", {
        host,
        name: visibleName,
        groups: [{ groupid: groupid }],
        templates: [{ templateid: templateid }],
        tags: [{ tag: "application", value: "wifi-marketing" }],
      });
      hosts = [{ hostid: result.hostids[0] }];
    }
    const hostid = hosts[0].hostid;
    // A retired target that reports again is re-enabled so its pushes are accepted.
    if (String(hosts[0].status ?? "0") === "1")
      await this.call("host.update", { hostid, status: 0 });
    let items = await this.items(hostid, false);
    let created = false;
    for (const metric of Object.keys(metrics))
      if (!items.some((i) => i.key_ === metric)) {
        created = true;
        await this.call("item.create", {
          hostid,
          name: metric,
          key_: metric,
          type: 2,
          value_type: 0,
          delay: "0",
          history: "30d",
          trends: "365d",
          units: metric.endsWith("percent")
            ? "%"
            : metric.endsWith("bytes")
              ? "B"
              : metric.endsWith("bytes_sec")
                ? "Bps"
                : "",
        });
      }
    if (created) items = await this.items(hostid, false);
    await this.ensureTriggers(hostid, host, items.filter(item => Object.prototype.hasOwnProperty.call(metrics,item.key_)));
    return { hostid, items };
  }
  private agent?: { at: number; value: ReturnType<ZabbixClient["configureAgent"]> };
  provisionAgentHost() {
    if (this.agent && Date.now() - this.agent.at < this.ttl) return this.agent.value;
    const value = this.configureAgent();
    this.agent = { at: Date.now(), value };
    value.catch(() => { if (this.agent?.value === value) this.agent = undefined; });
    return value;
  }
  private configureAgent() {
    const pending = this.provisioning.then(async () => {
      const hostname =
          process.env.MONITOR_AGENT_HOSTNAME || "wifi-marketing-host",
        templateName = "WiFi Marketing host active";
      let groups = await this.call<any[]>("hostgroup.get", {
        filter: { name: ["WiFi Marketing"] },
      });
      if (!groups.length) {
        const result = await this.call("hostgroup.create", {
          name: "WiFi Marketing",
        });
        groups = [{ groupid: result.groupids[0] }];
      }
      let templateGroups = await this.call<any[]>("templategroup.get", {
        filter: { name: ["WiFi Marketing"] },
      });
      if (!templateGroups.length) {
        const result = await this.call("templategroup.create", {
          name: "WiFi Marketing",
        });
        templateGroups = [{ groupid: result.groupids[0] }];
      }
      let templates = await this.call<any[]>("template.get", {
        filter: { host: [templateName] },
      });
      if (!templates.length) {
        const result = await this.call("template.create", {
          host: templateName,
          groups: [{ groupid: templateGroups[0].groupid }],
        });
        templates = [{ templateid: result.templateids[0] }];
      }
      const itemKeys = {
        "cpu.percent": "system.cpu.util[,idle]",
        "memory.percent": "host.memory.percent",
        "disk.percent": "vfs.fs.size[/hostfs,pused]",
        "uptime.seconds": "system.uptime",
        available: "agent.ping",
      };
      const meminfoKey = "vfs.file.contents[/hostfs/proc/meminfo]";
      let existing = await this.items(templates[0].templateid);
      for (const [metric, key] of Object.entries(itemKeys)) {
        if (metric === "memory.percent") continue;
        if (!existing.some((i) => i.key_ === key))
          await this.call("item.create", {
            hostid: templates[0].templateid,
            name: metric,
            key_: key,
            type: 7,
            value_type: 0,
            delay: "30s",
            history: "30d",
            trends: "365d",
            units: metric.endsWith("percent")
              ? "%"
              : metric.endsWith("seconds")
                ? "s"
                : "",
            ...(metric === "cpu.percent"
              ? {
                  preprocessing: [
                    {
                      type: 21,
                      params: "return 100 - Number(value);",
                      error_handler: 0,
                    },
                  ],
                }
              : {}),
          });
      }
      existing = await this.items(templates[0].templateid);
      const legacyRawMemory = existing.find(
        (i) => i.key_ === "host.meminfo.raw",
      );
      if (legacyRawMemory) {
        await this.call("item.update", {
          itemid: legacyRawMemory.itemid,
          name: "Host memory info",
          key_: meminfoKey,
        });
        existing = await this.items(templates[0].templateid);
      }
      if (!existing.some((i) => i.key_ === meminfoKey))
        await this.call("item.create", {
          hostid: templates[0].templateid,
          name: "Host memory info",
          key_: meminfoKey,
          type: 7,
          value_type: 4,
          delay: "30s",
          history: "7d",
          trends: "0",
        });
      existing = await this.items(templates[0].templateid);
      const rawMemory = existing.find((i) => i.key_ === meminfoKey);
      if (!rawMemory) throw new Error("Host memory source item unavailable");
      if (!existing.some((i) => i.key_ === itemKeys["memory.percent"]))
        await this.call("item.create", {
          hostid: templates[0].templateid,
          name: "memory.percent",
          key_: itemKeys["memory.percent"],
          type: 18,
          value_type: 0,
          master_itemid: rawMemory.itemid,
          history: "30d",
          trends: "365d",
          units: "%",
          preprocessing: [
            {
              type: 21,
              params:
                'var total = value.match(/^MemTotal:\\s+(\\d+)/m); var available = value.match(/^MemAvailable:\\s+(\\d+)/m); if (!total || !available || Number(total[1]) <= 0) throw "Linux meminfo is incomplete"; return ((Number(total[1]) - Number(available[1])) / Number(total[1])) * 100;',
              error_handler: 0,
            },
          ],
        });
      let hosts = await this.call<any[]>("host.get", {
        filter: { host: [hostname] },
      });
      if (!hosts.length) {
        const result = await this.call("host.create", {
          host: hostname,
          name: "Máy chủ ứng dụng",
          groups: [{ groupid: groups[0].groupid }],
          templates: [{ templateid: templates[0].templateid }],
          tags: [{ tag: "application", value: "wifi-marketing" }],
        });
        hosts = [{ hostid: result.hostids[0] }];
      }
      const items = await this.items(hosts[0].hostid);
      await this.ensureTriggers(hosts[0].hostid, hostname, items, itemKeys);
      return { hostid: String(hosts[0].hostid), itemKeys };
    });
    this.provisioning = pending.catch(() => {});
    return pending;
  }
  items(hostid: string, latest = true) {
    return this.call<ZabbixItem[]>("item.get", {
      hostids: [hostid],
      output: [
        "itemid",
        "key_",
        "name",
        "value_type",
        ...(latest ? ["lastvalue", "lastclock"] : []),
        "units",
      ],
    });
  }
  async ensureTriggers(
    hostid: string,
    host: string,
    items: ZabbixItem[],
    metricKeys: Record<string, string> = {},
  ) {
    const existing = await this.call<any[]>("trigger.get", {
      hostids: [hostid],
      output: ["triggerid", "description", "expression", "priority"],
      expandExpression: true,
    });
    const specs: {
      description: string;
      expression: string;
      priority: number;
    }[] = [];
    for (const metric of ["cpu.percent", "memory.percent", "disk.percent"])
      if (items.some((i) => i.key_ === (metricKeys[metric] || metric))) {
        for (const [level, priority] of [
          [
            Number(
              process.env[
                metric.startsWith("disk")
                  ? "MONITOR_DISK_WARN"
                  : "MONITOR_RESOURCE_WARN"
              ] || (metric.startsWith("disk") ? 85 : 80),
            ),
            2,
          ],
          [
            Number(
              process.env[
                metric.startsWith("disk")
                  ? "MONITOR_DISK_CRIT"
                  : "MONITOR_RESOURCE_CRIT"
              ] || (metric.startsWith("disk") ? 95 : 90),
            ),
            4,
          ],
        ])
          specs.push({
            description: `${metric} above ${level}% for 5 minutes`,
            expression: `min(/${host}/${metricKeys[metric] || metric},5m)>${level} and count(/${host}/${metricKeys[metric] || metric},5m)>=10`,
            priority,
          });
      }
    if (items.some((i) => i.key_ === (metricKeys.available || "available")))
      specs.push(
        {
          description: "Offline for three polls",
          expression: `max(/${host}/${metricKeys.available || "available"},#3)=0 and count(/${host}/${metricKeys.available || "available"},#3)=3`,
          priority: 4,
        },
        {
          description: "Collector data is stale",
          expression: `nodata(/${host}/${metricKeys.available || "available"},${Number(process.env.MONITOR_STALE_SECONDS || 120)}s)=1`,
          priority: 3,
        },
      );
    // A few quarantined leases (e.g. one phone with a private MAC answering ARP) are normal on guest pools.
    const operationalSpecs: [string,string,string,number][] = [
      ['dhcp.free.percent','DHCP pool below 20% free','<20',3],
      ['dhcp.conflicts.count','DHCP address conflicts detected',`>=${Math.max(1,Number(process.env.MONITOR_DHCP_CONFLICT_WARN)||5)}`,3],
      ['uplink.mbps','AP wired uplink below 1 Gbps','<1000',2],
      ['tls.remaining.days','Portal TLS certificate expires within 30 days','<30',4],
      ['tls.check.failed','Portal TLS certificate observation failed','=1',3],
      ['worker.age.seconds','WiFi worker heartbeat older than 120 seconds','>120',3],
      ['worker.heartbeat.missing','WiFi worker heartbeat missing','=1',3],
      ['worker.failed.count','WiFi worker reports failures','>0',3],
      ['worker.blocked.count','WiFi worker reports blocked work','>0',2],
    ];
    // Portal API service levels (window metrics from the Caddy access log) and service probes.
    const env=(name:string,fallback:number)=>{const v=Number(process.env[name]);return Number.isFinite(v)&&v>0?v:fallback;};
    const p95Key=metricKeys['http.latency.p95.ms']||'http.latency.p95.ms',errKey=metricKeys['http.5xx.percent']||'http.5xx.percent',rpmKey=metricKeys['http.rpm']||'http.rpm',respKey=metricKeys['response.ms']||'response.ms';
    if(items.some(i=>i.key_===p95Key)){
      specs.push({description:`API p95 above ${env('MONITOR_API_P95_WARN_MS',2000)} ms for 5 minutes`,expression:`min(/${host}/${p95Key},5m)>${env('MONITOR_API_P95_WARN_MS',2000)}`,priority:2});
      specs.push({description:`API p95 above ${env('MONITOR_API_P95_CRIT_MS',5000)} ms for 5 minutes`,expression:`min(/${host}/${p95Key},5m)>${env('MONITOR_API_P95_CRIT_MS',5000)}`,priority:4});
    }
    if(items.some(i=>i.key_===errKey)&&items.some(i=>i.key_===rpmKey))
      specs.push({description:`API 5xx above ${env('MONITOR_API_5XX_PERCENT',5)}% for 5 minutes`,expression:`avg(/${host}/${errKey},5m)>${env('MONITOR_API_5XX_PERCENT',5)} and avg(/${host}/${rpmKey},5m)>=5`,priority:4});
    if(items.some(i=>i.key_===respKey))
      specs.push({description:`Service response above ${env('MONITOR_SERVICE_RESPONSE_MS',1000)} ms for 5 minutes`,expression:`avg(/${host}/${respKey},5m)>${env('MONITOR_SERVICE_RESPONSE_MS',1000)}`,priority:2});
    for(const [metric,description,condition,priority] of operationalSpecs){
      const key=metricKeys[metric]||metric;
      if(items.some(i=>i.key_===key))specs.push({description,expression:`last(/${host}/${key})${condition}`,priority});
    }
    for (const spec of specs) {
      const previous = existing.find(
        (trigger) => trigger.description === spec.description,
      );
      if (!previous)
        await this.call("trigger.create", spec);
      else if (
        previous.expression !== spec.expression ||
        Number(previous.priority) !== spec.priority
      )
        await this.call("trigger.update", {
          triggerid: previous.triggerid,
          expression: spec.expression,
          priority: spec.priority,
        });
    }
  }
  /** Disabling the host silences its nodata/offline triggers for a retired target. */
  async disableHost(hostid: string) {
    await this.call("host.update", { hostid, status: 1 });
  }
  async history(
    item: ZabbixItem,
    seconds: number,
    end?: number,
  ): Promise<import("./analytics").Point[]> {
    const until = Math.floor((end ?? Date.now()) / 1000);
    const since = Math.floor((end ?? Date.now()) / 1000 - seconds);
    if (seconds > 86400) {
      const rows = await this.call<any[]>("trend.get", {
        itemids: [item.itemid],
        time_from: since,
        ...(end === undefined ? {} : { time_till: until }),
        output: "extend",
        sortfield: "clock",
        sortorder: "ASC",
        limit: 10000,
      });
      return rows.map((r) => ({
        at: Number(r.clock) * 1000,
        value: finite(r.value_avg) ?? null,
        ...(finite(r.num) !== undefined ? { samples: finite(r.num) } : {}),
        ...(finite(r.value_max) !== undefined
          ? { maximum: finite(r.value_max) }
          : {}),
      }));
    }
    const rows = await this.call<HistoryPoint[]>("history.get", {
      history: Number(item.value_type),
      itemids: [item.itemid],
      time_from: since,
      ...(end === undefined ? {} : { time_till: until }),
      output: "extend",
      sortfield: "clock",
      sortorder: "ASC",
      limit: 10000,
    });
    return rows.map((r) => ({
      at: Number(r.clock) * 1000,
      value: finite(r.value) ?? null,
    }));
  }
}
export const zabbix = new ZabbixClient();
