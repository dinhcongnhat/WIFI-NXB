import { beforeEach, describe, expect, it, vi } from "vitest";
const s = vi.hoisted(() => ({ queue: [] as string[], processing: [] as string[], dead: [] as string[], counters: new Map<string, number>(), persisted: [] as any[], fail: false }));
vi.mock("@/lib/prisma", () => ({
  prisma: { operationalLog: { upsert: async ({ create }: any) => { if (s.fail) throw new Error("db"); s.persisted.push(create); }, create: async ({ data }: any) => { if (s.fail) throw new Error("db"); s.persisted.push(data); } } },
}));
vi.mock("@/lib/redis", () => ({
  redis: {
    lindex: async () => s.processing.at(-1) ?? null,
    rpoplpush: async () => { const v = s.queue.pop(); if (v === undefined) return null; s.processing.unshift(v); return v; },
    lrem: async (_k: string, _n: number, v: string) => { const i = s.processing.indexOf(v); if (i >= 0) s.processing.splice(i, 1); },
    incr: async (k: string) => { const n = (s.counters.get(k) ?? 0) + 1; s.counters.set(k, n); return n; },
    expire: async () => 1,
    multi: () => { const ops: (() => void)[] = []; const t: any = {
      lpush: (_k: string, v: string) => (ops.push(() => s.dead.unshift(v)), t),
      ltrim: () => t,
      lrem: (_k: string, _n: number, v: string) => (ops.push(() => { const i = s.processing.indexOf(v); if (i >= 0) s.processing.splice(i, 1); }), t),
      exec: async () => ops.forEach((op) => op()),
    }; return t; },
  },
}));
import { drainLogs } from "@/lib/monitor/logs";
beforeEach(() => { s.queue = []; s.processing = []; s.dead = []; s.counters.clear(); s.persisted = []; s.fail = false; vi.spyOn(console, "warn").mockImplementation(() => {}); });
describe("operational log drain poison handling (audit F-41573f0da9)", () => {
  it("dead-letters unparsable entries immediately and keeps draining", async () => {
    s.queue = [JSON.stringify({ source: "app", severity: "info", message: "ok" }), "{broken"];
    await drainLogs();
    expect(s.dead).toEqual(["{broken"]);
    expect(s.persisted).toHaveLength(1);
    expect(s.processing).toEqual([]);
  });
  it("retries a failing entry, then dead-letters it after five attempts", async () => {
    s.fail = true;
    s.queue = [JSON.stringify({ source: "app", severity: "info", message: "x" })];
    for (let i = 0; i < 4; i++) await expect(drainLogs()).rejects.toThrow(/drain failed/);
    expect(s.dead).toEqual([]);
    await drainLogs();
    expect(s.dead).toHaveLength(1);
    expect(s.processing).toEqual([]);
  });
});
