import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
const fixture = vi.hoisted(() => ({ call: vi.fn(), targets: [] as any[] }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    monitoringTarget: { findMany: async () => fixture.targets },
  },
}));
vi.mock("@/lib/redis", () => ({
  redis: { get: async () => null, set: async () => undefined },
}));
vi.mock("@/lib/api-access", () => ({
  withPermission: (_level: string, handler: any) => handler,
  getIdentity: vi.fn(),
}));
vi.mock("@/lib/network/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/monitor/zabbix", () => ({ zabbix: { call: fixture.call } }));
import { events } from "@/lib/monitor/api";
beforeEach(()=>{fixture.call.mockReset();fixture.targets=[{id:"target-1",zabbixHostId:"1",name:"Máy chủ",kind:"host",status:"online",lastSeenAt:new Date(),metadata:{metrics:{}}}];vi.stubEnv("ZABBIX_API_URL", "http://zabbix.test");vi.stubEnv("ZABBIX_API_TOKEN", "test");});
afterEach(()=>vi.unstubAllEnvs());
describe("custom event history boundary", () => {
  it("never sends selectHosts to problem.get (Zabbix 7 rejects it) and joins hosts from event.get", async () => {
    fixture.call.mockImplementation(async (method: string, params: any) => {
      if (method === "problem.get") {
        if ("selectHosts" in params) throw new Error('unexpected parameter "selectHosts"');
        return [{ eventid: "9", clock: String(Math.floor(Date.now() / 1000) - 60), name: "Live" }];
      }
      if (params.eventids) return [{ eventid: "9", hosts: [{ hostid: "1", name: "Máy chủ" }] }];
      return [];
    });
    const body = await (await events(new NextRequest("http://localhost/api/monitor/events"))).json();
    expect(body.source).not.toBe("local-fallback");
    expect(body.data.problems).toEqual([expect.objectContaining({ eventid: "9", hosts: [{ hostid: "1", name: "Máy chủ" }] })]);
  });

  it("keeps pre-range active problems but excludes later-created current problems and identifies present state", async () => {
    const end = Date.now() - 86400000,
      start = end - 3600000;
    fixture.call.mockImplementation(async (method: string) =>
      method === "problem.get"
        ? [
            {
              eventid: "1",
              clock: String(Math.floor((start - 3600000) / 1000)),
              name: "Older still active",
              r_eventid: "0",
            },
            {
              eventid: "2",
              clock: String(Math.floor((end + 3600000) / 1000)),
              name: "Future relative to selected range",
              r_eventid: "0",
            },
          ]
        : [
            {
              eventid: "3",
              clock: String(Math.floor((start + 1800000) / 1000)),
              name: "In-range event",
            },
            {
              eventid: "4",
              clock: String(Math.floor((end + 10000) / 1000)),
              name: "Out of bounds",
            },
          ],
    );
    const q = new URLSearchParams({
      time: "custom",
      from: new Date(start).toISOString(),
      to: new Date(end).toISOString(),
    });
    const response = await events(
      new NextRequest(`http://localhost/api/monitor/events?${q}`),
    );
    const body = await response.json();
    expect(body.data.problems.map((e: any) => e.eventid)).toEqual(["1"]);
    expect(body.data.history.map((e: any) => e.eventid)).toEqual(["3"]);
    expect(body.data.stateAsOf).toBe("current");
    expect(body.data.stateNote).toContain("không phải ảnh chụp lịch sử");
    expect(fixture.call).toHaveBeenCalledWith(
      "event.get",
      expect.objectContaining({ time_till: Math.floor(end / 1000) }),
    );
  });

  it("does not turn old resource samples or unavailable sources into live device incidents", async () => {
    const now = Date.now();
    fixture.targets = [{
      id: "stale-host",
      zabbixHostId: "1",
      name: "Máy chủ ứng dụng",
      kind: "host",
      status: "source-unavailable",
      lastSeenAt: new Date(now - 2 * 60 * 60 * 1000),
      metadata: { metrics: { "memory.percent": 98.3, "cpu.percent": 62.6 } },
    }];
    fixture.call.mockRejectedValue(new Error("Zabbix unavailable"));

    const response = await events(new NextRequest("http://localhost/api/monitor/events"));
    const body = await response.json();

    expect(body.quality).toBe("degraded");
    expect(body.source).toBe("local-fallback");
    expect(body.data.stateNote).toContain("Zabbix");
    expect(body.data.problems).toEqual([]);
  });

  it("keeps resource alerts for fresh online samples when the Zabbix API is unavailable", async () => {
    fixture.targets = [{
      id: "fresh-host",
      zabbixHostId: "1",
      name: "Máy chủ ứng dụng",
      kind: "host",
      status: "online",
      lastSeenAt: new Date(),
      metadata: { metrics: { "memory.percent": 98.3 } },
    }];
    fixture.call.mockRejectedValue(new Error("Zabbix unavailable"));

    const response = await events(new NextRequest("http://localhost/api/monitor/events"));
    const body = await response.json();

    expect(body.data.problems.map((event: any) => event.eventid)).toContain("mem_fresh-host");
  });
});
