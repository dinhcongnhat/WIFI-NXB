import { describe, it, expect, vi } from "vitest";
import { ZabbixClient } from "../src/lib/monitor/zabbix";
const reply = (result: any) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", result }), { status: 200 });
describe("Zabbix 7 transport", () => {
  it("rejects HTTP, JSONRPC and per-item errors", async () => {
    const http = new ZabbixClient(
      "http://local",
      "server-token",
      vi.fn(async () => new Response("", { status: 503 })) as any,
    );
    await expect(http.call("history.get")).rejects.toThrow("HTTP 503");
    const rpc = new ZabbixClient(
      "http://local",
      "server-token",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { code: -32602, message: "Invalid params" },
            }),
          ),
      ) as any,
    );
    await expect(rpc.call("history.get")).rejects.toThrow("Invalid params");
    const partial = new ZabbixClient(
      "http://local",
      "server-token",
      vi.fn(async () =>
        reply({ data: [{ itemid: "1", error: "Item disabled" }] }),
      ) as any,
    );
    await expect(
      partial.push([{ itemid: "1", value: 10, clock: 1 }]),
    ).rejects.toThrow("rejected");
  });
  it("rejects missing and mismatched push acknowledgements", async () => {
    for (const data of [[], [{ itemid: "2" }]]) {
      const client = new ZabbixClient(
        "http://local",
        "token",
        vi.fn(async () => reply({ data })) as any,
      );
      await expect(
        client.push([{ itemid: "1", value: 10, clock: 1 }]),
      ).rejects.toThrow();
    }
  });
  it("accepts numeric Zabbix 7 item acknowledgements and rejects duplicated IDs", async () => {
    const client = new ZabbixClient(
      "http://local",
      "token",
      vi.fn(async () => reply({ data: [{ itemid: 1 }] })) as any,
    );
    await expect(
      client.push([{ itemid: "1", value: 10, clock: 1 }]),
    ).resolves.toBeUndefined();
    const duplicate = new ZabbixClient(
      "http://local",
      "token",
      vi.fn(async () => reply({ data: [{ itemid: 1 }, { itemid: 1 }] })) as any,
    );
    await expect(
      duplicate.push([
        { itemid: "1", value: 10, clock: 1 },
        { itemid: "2", value: 10, clock: 1 },
      ]),
    ).rejects.toThrow("mismatched");
  });
  it("keeps token server side and sends bearer authentication only for authenticated calls", async () => {
    const fetcher = vi.fn(async () => reply("7.0.0"));
    const client = new ZabbixClient(
      "http://local",
      "sensitive",
      fetcher as any,
    );
    await client.call("apiinfo.version");
    expect(
      (fetcher.mock.calls[0] as any)[1].headers.Authorization,
    ).toBeUndefined();
    await client.call("item.get");
    expect((fetcher.mock.calls[1] as any)[1].headers.Authorization).toBe(
      "Bearer sensitive",
    );
    expect((fetcher.mock.calls[1] as any)[1].body).not.toContain("sensitive");
  });
  it("uses trend averages for long windows and raw typed history otherwise", async () => {
    const fetcher = vi.fn(async (_url: any, request: any) =>
      reply(
        JSON.parse(request.body).method === "trend.get"
          ? [{ clock: "1", value_avg: "42" }]
          : [{ clock: "2", value: "43", itemid: "1" }],
      ),
    );
    const client = new ZabbixClient("http://local", "token", fetcher as any);
    const item = {
      itemid: "1",
      key_: "cpu.percent",
      name: "CPU",
      value_type: "0",
    };
    expect(await client.history(item, 604800)).toEqual([
      { at: 1000, value: 42 },
    ]);
    expect(await client.history(item, 3600)).toEqual([{ at: 2000, value: 43 }]);
  });
  it("provisions idempotently with explicit retention and sustained thresholds", async () => {
    const groups: any[] = [],
      templates: any[] = [],
      hosts: any[] = [],
      items: Record<string, any[]> = {},
      triggers: any[] = [];
    const created: any[] = [];
    const transport = vi.fn(async (_url: any, request: any) => {
      const { method, params: p } = JSON.parse(request.body);
      let result: any = [];
      if (method === "hostgroup.get") result = groups;
      if (method === "hostgroup.create") {
        groups.push({ groupid: "1" });
        result = { groupids: ["1"] };
      }
      if (method === "templategroup.get") result = [{ groupid: "9" }];
      if (method === "template.get") result = templates;
      if (method === "template.create") {
        templates.push({ templateid: "2" });
        items["2"] = [];
        result = { templateids: ["2"] };
      }
      if (method === "host.get")
        result = hosts.filter((host) => host.host === p.filter?.host?.[0]);
      if (method === "host.create") {
        if (hosts.some((host) => host.name === p.name))
          return new Response(
            JSON.stringify({
              error: {
                code: -32602,
                message: "Invalid params.",
                data: `Host with the same visible name "${p.name}" already exists.`,
              },
            }),
          );
        const hostid = String(hosts.length + 3);
        hosts.push({ hostid, host: p.host, name: p.name });
        items[hostid] = [...items[p.templates[0].templateid]];
        result = { hostids: [hostid] };
      }
      if (method === "item.get") result = items[p.hostids[0]] || [];
      if (method === "item.create") {
        const item = { ...p, itemid: String(created.length + 10) };
        created.push(item);
        (items[p.hostid] ||= []).push(item);
        result = { itemids: [item.itemid] };
      }
      if (method === "trigger.get") result = triggers;
      if (method === "trigger.create") {
        triggers.push(p);
        result = { triggerids: ["1"] };
      }
      return reply(result);
    });
    const client = new ZabbixClient("http://local", "token", transport as any);
    await client.provision("router1", "Router", {
      available: 1,
      "cpu.percent": 40,
      "disk.percent": 20,
    });
    const count = created.length;
    await client.provision("router1", "Router", {
      available: 1,
      "cpu.percent": 42,
      "disk.percent": 30,
    });
    expect(created.length).toBe(count);
    expect(groups).toHaveLength(1);
    expect(hosts).toHaveLength(1);
    expect(
      created.every(
        (i) => i.type === 2 && i.history === "30d" && i.trends === "365d",
      ),
    ).toBe(true);
    expect(
      triggers.some(
        (t) => t.expression.includes("5m") && t.expression.includes(">=10"),
      ),
    ).toBe(true);
    expect(
      triggers.some((t) => t.description === "Offline for three polls"),
    ).toBe(true);
    await client.provision("dhcp.switch-a.alerts", "DHCP server alerts", {
      available: 1,
    });
    await client.provision("dhcp.switch-b.alerts", "DHCP server alerts", {
      available: 1,
    });
    const dhcpHostNames = hosts
      .filter((host) => host.host.startsWith("wifi.dhcp.switch-"))
      .map((host) => host.name);
    expect(dhcpHostNames).toHaveLength(2);
    expect(new Set(dhcpHostNames).size).toBe(2);
    expect(dhcpHostNames.every((name) => name.includes("["))).toBe(true);
    triggers.length = 0;
    await client.provision("router1", "Router", {"tls.remaining.days": 190});
    expect(triggers.some(t=>t.description === "Collector data is stale")).toBe(false);
  });
});

describe("provision cache", () => {
  it("reuses a provisioned host while the metric set is unchanged and reconciles when it changes", async () => {
    const methods: string[] = [];
    const transport = vi.fn(async (_url: any, request: any) => {
      const { method } = JSON.parse(request.body);
      methods.push(method);
      if (method === "hostgroup.get" || method === "templategroup.get") return reply([{ groupid: "1" }]);
      if (method === "template.get") return reply([{ templateid: "2" }]);
      if (method === "host.get") return reply([{ hostid: "3", status: "0" }]);
      if (method === "item.get") return reply([{ itemid: "9", key_: "available" }]);
      return reply([]);
    });
    const client = new ZabbixClient("http://local", "token", transport as any);
    await client.provision("ap1", "AP", { available: 1 });
    const first = methods.length;
    await client.provision("ap1", "AP", { available: 0 });
    expect(methods.length).toBe(first);
    await client.provision("ap1", "AP", { available: 1, "cpu.percent": 3 });
    expect(methods.length).toBeGreaterThan(first);
    const expanded = methods.length;
    await client.provision("ap1", "AP", {available: 1, "cpu.percent": undefined});
    expect(methods.length).toBe(expanded);
    client.forget("ap1");
    const before = methods.length;
    await client.provision("ap1", "AP", { available: 1, "cpu.percent": 3 });
    expect(methods.length).toBeGreaterThan(before);
  });
});

describe("host Agent2 automatic onboarding", () => {
  it("creates active host template, transforms idle into used CPU, and retains actual item mapping", async () => {
    const created: any[] = [],
      groups: any[] = [],
      templates: any[] = [],
      hosts: any[] = [],
      items: Record<string, any[]> = {},
      triggers: any[] = [];
    const transport = vi.fn(async (_url: any, request: any) => {
      const { method, params: p } = JSON.parse(request.body);
      let result: any = [];
      if (method === "hostgroup.get") result = groups;
      if (method === "hostgroup.create") {
        groups.push({ groupid: "1" });
        result = { groupids: ["1"] };
      }
      if (method === "templategroup.get") result = [{ groupid: "2" }];
      if (method === "template.get") result = templates;
      if (method === "template.create") {
        templates.push({ templateid: "3" });
        items["3"] = [];
        result = { templateids: ["3"] };
      }
      if (method === "host.get") result = hosts;
      if (method === "host.create") {
        hosts.push({ hostid: "4" });
        items["4"] = [...items["3"]];
        result = { hostids: ["4"] };
      }
      if (method === "item.get") result = items[p.hostids[0]] || [];
      if (method === "item.create") {
        const item = { ...p, itemid: String(created.length + 10) };
        created.push(item);
        (items[p.hostid] ||= []).push(item);
        result = { itemids: [item.itemid] };
      }
      if (method === "trigger.get") result = triggers;
      if (method === "trigger.create") {
        triggers.push(p);
        result = { triggerids: ["1"] };
      }
      return reply(result);
    });
    const client = new ZabbixClient("http://local", "token", transport as any);
    const first = await client.provisionAgentHost();
    await client.provisionAgentHost();
    expect(created).toHaveLength(6);
    expect(
      created.filter((i) => i.type === 7).every((i) => i.delay === "30s"),
    ).toBe(true);
    const cpu = created.find((i) => i.name === "cpu.percent");
    expect(cpu.key_).toBe("system.cpu.util[,idle]");
    expect(cpu.preprocessing[0]).toMatchObject({
      type: 21,
      params: "return 100 - Number(value);",
    });
    expect(first.itemKeys["disk.percent"]).toBe("vfs.fs.size[/hostfs,pused]");
    expect(first.itemKeys["memory.percent"]).toBe("host.memory.percent");
    const rawMemory = created.find(
      (i) => i.key_ === "vfs.file.contents[/hostfs/proc/meminfo]",
    );
    expect(rawMemory).toMatchObject({
      type: 7,
      value_type: 4,
      key_: "vfs.file.contents[/hostfs/proc/meminfo]",
    });
    const memory = created.find((i) => i.key_ === "host.memory.percent");
    expect(memory).toMatchObject({
      type: 18,
      value_type: 0,
      master_itemid: rawMemory.itemid,
      preprocessing: [
        {
          type: 21,
          params: expect.stringContaining("MemAvailable"),
        },
      ],
    });
    expect(memory.preprocessing[0].params).toContain("MemAvailable:\\s+");
    expect(memory.preprocessing[0].params).toContain("(\\d+)");
    const parseMemoryPercent = new Function(
      "value",
      memory.preprocessing[0].params,
    ) as (value: string) => number;
    expect(
      parseMemoryPercent(
        "MemTotal: 100 kB\nMemAvailable: 40 kB\n",
      ),
    ).toBe(60);
    expect(
      triggers.some((t) => t.expression.includes("system.cpu.util[,idle]")),
    ).toBe(true);
  });
});

describe("Agent2 memory source migration", () => {
  it("repairs the previously unsupported host memory master item in place", async () => {
    const items: any[] = [
      {
        itemid: "old-master",
        key_: "host.meminfo.raw",
        name: "Host memory info",
        value_type: "4",
      },
      {
        itemid: "dependent",
        key_: "host.memory.percent",
        name: "memory.percent",
        value_type: "0",
        master_itemid: "old-master",
      },
    ];
    const updates: any[] = [];
    const transport = vi.fn(async (_url: any, request: any) => {
      const { method, params } = JSON.parse(request.body);
      if (method === "hostgroup.get") return reply([{ groupid: "1" }]);
      if (method === "templategroup.get") return reply([{ groupid: "2" }]);
      if (method === "template.get") return reply([{ templateid: "3" }]);
      if (method === "item.get") return reply(items);
      if (method === "item.update") {
        updates.push(params);
        Object.assign(items.find((item) => item.itemid === params.itemid), params);
        return reply({ itemids: [params.itemid] });
      }
      if (method === "item.create") {
        const item = { ...params, itemid: `created-${items.length}` };
        items.push(item);
        return reply({ itemids: [item.itemid] });
      }
      if (method === "host.get") return reply([{ hostid: "4" }]);
      if (method === "trigger.get") return reply([]);
      if (method === "trigger.create") return reply({ triggerids: ["9"] });
      return reply([]);
    });
    const client = new ZabbixClient("http://local", "token", transport as any);

    await client.provisionAgentHost();

    expect(updates).toContainEqual({
      itemid: "old-master",
      name: "Host memory info",
      key_: "vfs.file.contents[/hostfs/proc/meminfo]",
    });
    expect(items.filter((item) => item.key_ === "host.meminfo.raw")).toEqual([]);
    expect(
      items.find((item) => item.key_ === "host.memory.percent")?.master_itemid,
    ).toBe("old-master");
  });
});

describe("Zabbix explicit history bounds", () => {
  it("forwards time_from and time_till to both history and trend queries", async () => {
    const requests: any[] = [];
    const transport = vi.fn(async (_url: any, request: any) => {
      requests.push(JSON.parse(request.body));
      return reply([]);
    });
    const client = new ZabbixClient("http://local", "token", transport as any),
      item = {
        itemid: "1",
        key_: "available",
        name: "Available",
        value_type: "0",
      };
    const end = Date.parse("2026-10-22T12:00:00Z");
    await client.history(item, 3600, end);
    await client.history(item, 604800, end);
    expect(requests[0]).toMatchObject({
      method: "history.get",
      params: { time_from: end / 1000 - 3600, time_till: end / 1000 },
    });
    expect(requests[1]).toMatchObject({
      method: "trend.get",
      params: { time_from: end / 1000 - 604800, time_till: end / 1000 },
    });
  });
});

describe('operational triggers',()=>{
 it('updates an existing memory trigger when the monitored item key changes',async()=>{
  const updates:any[]=[];const oldExpression='min(/wifi-marketing-host/vm.memory.size[pused],5m)>80 and count(/wifi-marketing-host/vm.memory.size[pused],5m)>=10';
  const client=new ZabbixClient('http://local','token',async(_url,request)=>{const {method,params}=JSON.parse(String(request?.body));if(method==='trigger.get')return reply([{triggerid:'77',description:'memory.percent above 80% for 5 minutes',expression:oldExpression}]);if(method==='trigger.update')updates.push(params);return reply({triggerids:['1']});});
  await client.ensureTriggers('1','wifi-marketing-host',[{key_:'host.memory.percent',itemid:'2',name:'memory.percent',value_type:'0'},{key_:'agent.ping',itemid:'3',name:'available',value_type:'0'}],{'memory.percent':'host.memory.percent',available:'agent.ping'});
  expect(updates).toHaveLength(1);expect(updates[0]).toMatchObject({triggerid:'77'});expect(updates[0].expression).toContain('/wifi-marketing-host/host.memory.percent');expect(updates[0].expression).not.toContain('vm.memory.size[pused]');
 });
 it('provisions actionable DHCP, uplink, certificate and worker alerts only for observed metrics',async()=>{
  const triggers:any[]=[];const client=new ZabbixClient('http://local','token',async(_url,request)=>{const {method,params}=JSON.parse(String(request?.body));if(method==='trigger.create')triggers.push(params);return reply(method==='trigger.get'?[]:{triggerids:['1']});});
  const keys=['dhcp.free.percent','dhcp.conflicts.count','uplink.mbps','tls.remaining.days','tls.check.failed','worker.age.seconds','worker.heartbeat.missing','worker.failed.count','worker.blocked.count'];
  await client.ensureTriggers('1','test',keys.map(key=>({key_:key,itemid:key,name:key,value_type:'0'})));
  expect(triggers.some(t=>t.expression.includes('/dhcp.free.percent')&&t.expression.includes('<20'))).toBe(true);
  expect(triggers.some(t=>t.expression.includes('/dhcp.conflicts.count')&&t.expression.includes('>=5'))).toBe(true);
  expect(triggers.some(t=>t.expression.includes('/uplink.mbps')&&t.expression.includes('<1000'))).toBe(true);
  expect(triggers.some(t=>t.expression.includes('/tls.remaining.days')&&t.expression.includes('<30'))).toBe(true);
  expect(triggers.some(t=>t.expression.includes('/worker.age.seconds')&&t.expression.includes('>120'))).toBe(true);
  expect(triggers.some(t=>t.expression.includes('/worker.heartbeat.missing')&&t.expression.includes('=1'))).toBe(true);
  triggers.length=0;await client.ensureTriggers('2','empty',[]);expect(triggers).toEqual([]);
 });
});
it('requests expanded trigger expressions so unchanged triggers are not rewritten',async()=>{
 const calls:any[]=[];const reply=(result:any)=>new Response(JSON.stringify({jsonrpc:'2.0',id:1,result}),{status:200,headers:{'content-type':'application/json'}});
 const client=new ZabbixClient('http://local','token',async(_url,request)=>{const {method,params}=JSON.parse(String(request?.body));calls.push({method,params});return reply(method==='trigger.get'?[{triggerid:'77',description:'memory.percent above 80% for 5 minutes',expression:params.expandExpression?'min(/wifi-marketing-host/host.memory.percent,5m)>80 and count(/wifi-marketing-host/host.memory.percent,5m)>=10':'{37182}>80 and {37183}>=10',priority:'2'}]:{});});
 await client.ensureTriggers('1','wifi-marketing-host',[{itemid:'1',key_:'host.memory.percent'}] as any,{'memory.percent':'host.memory.percent'});
 expect(calls.find(c=>c.method==='trigger.get').params.expandExpression).toBe(true);
 expect(calls.filter(c=>c.method==='trigger.update')).toHaveLength(0);
});

describe('portal API and service triggers',()=>{
 it('creates sustained p95, 5xx-with-traffic and service response triggers only for observed items',async()=>{
  const triggers:any[]=[];const client=new ZabbixClient('http://local','token',async(_url,request)=>{const {method,params}=JSON.parse(String(request?.body));if(method==='trigger.create')triggers.push(params);return reply(method==='trigger.get'?[]:{triggerids:['1']});});
  const keys=['http.latency.p95.ms','http.5xx.percent','http.rpm','response.ms'];
  await client.ensureTriggers('1','wifi.api.captive',keys.map(key=>({key_:key,itemid:key,name:key,value_type:'0'})));
  expect(triggers.find(t=>t.priority===2&&t.expression.includes('/http.latency.p95.ms,5m)>2000'))).toBeTruthy();
  expect(triggers.find(t=>t.priority===4&&t.expression.includes('/http.latency.p95.ms,5m)>5000'))).toBeTruthy();
  expect(triggers.find(t=>t.expression.includes('/http.5xx.percent,5m)>5')&&t.expression.includes('/http.rpm,5m)>=5'))).toBeTruthy();
  expect(triggers.find(t=>t.expression.includes('avg(/wifi.api.captive/response.ms,5m)>1000'))).toBeTruthy();
  const none:any[]=[];const quiet=new ZabbixClient('http://local','token',async(_url,request)=>{const {method,params}=JSON.parse(String(request?.body));if(method==='trigger.create')none.push(params);return reply(method==='trigger.get'?[]:{triggerids:['1']});});
  await quiet.ensureTriggers('1','x',[{key_:'cpu.percent',itemid:'1',name:'cpu',value_type:'0'}]);
  expect(none.some(t=>/http|response/.test(t.expression))).toBe(false);
 });
 it('disables a retired host so its nodata trigger stops firing',async()=>{
  const calls:any[]=[];const client=new ZabbixClient('http://local','token',async(_url,request)=>{calls.push(JSON.parse(String(request?.body)));return reply({hostids:['9']});});
  await client.disableHost('9');
  expect(calls[0]).toMatchObject({method:'host.update',params:{hostid:'9',status:1}});
 });
});
