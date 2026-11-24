import { mkdtemp, writeFile, appendFile, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../src/lib/prisma", () => ({
  prisma: {
    monitoringCheckpoint: {
      findUnique: async ({ where }: any) => (store.has(where.key) ? { key: where.key, value: store.get(where.key) } : null),
      upsert: async ({ where, create, update }: any) => { store.set(where.key, store.has(where.key) ? update.value : create.value); },
    },
  },
}));
import { aggregateAccess, collectPortalAccess, parseAccessLine, percentile, readNewAccessLines } from "../src/lib/monitor/portal-access";

const line = (path: string, status: number, seconds: number) =>
  JSON.stringify({ level: "info", msg: "handled request", status, duration: seconds, portal_path: path }) + "\n";

let dir = "";
afterEach(async () => { store.clear(); if (dir) await rm(dir, { recursive: true, force: true }); dir = ""; });

describe("portal API access metrics", () => {
  it("parses only path, status and duration and ignores malformed lines", () => {
    expect(parseAccessLine(line("/api/captive", 200, 0.25))).toEqual({ path: "/api/captive", status: 200, durationMs: 250 });
    expect(parseAccessLine("not json")).toBeNull();
    expect(parseAccessLine(JSON.stringify({ status: 200 }))).toBeNull();
  });

  it("uses nearest-rank percentiles", () => {
    expect(percentile([], 95)).toBeUndefined();
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95)).toBe(100);
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
  });

  it("groups endpoints, keeps connect/status apart from connect and leaves latency missing without traffic", () => {
    const entries = [
      { path: "/api/connect", status: 200, durationMs: 100 },
      { path: "/api/connect/status", status: 200, durationMs: 40 },
      { path: "/api/connect/status", status: 503, durationMs: 9000 },
      { path: "/api/captive", status: 499, durationMs: 10000 },
      { path: "/admin", status: 200, durationMs: 5 },
    ];
    const byKey = Object.fromEntries(aggregateAccess(entries, 30).map((g) => [g.group.key, g]));
    expect(byKey["api.connect"].count).toBe(1);
    expect(byKey["api.connect-status"].count).toBe(2);
    expect(byKey["api.connect-status"].metrics["http.5xx.percent"]).toBe(50);
    expect(byKey["api.connect-status"].metrics["http.rpm"]).toBe(4);
    expect(byKey["api.captive"].metrics["http.abandoned.count"]).toBe(1);
    expect(byKey["api.portal"].metrics["http.rpm"]).toBe(0);
    expect(byKey["api.portal"].metrics["http.latency.p95.ms"]).toBeUndefined();
  });

  it("starts at end of file, then reads only appended complete lines and restarts on rotation", async () => {
    dir = await mkdtemp(join(tmpdir(), "caddy-"));
    const file = join(dir, "portal-access.json");
    await writeFile(file, line("/api/captive", 200, 0.1));
    const first = await readNewAccessLines(file, 1_000_000);
    expect(first).toMatchObject({ available: true, primed: false, lines: [] });
    await appendFile(file, line("/api/captive", 200, 0.2) + '{"partial":');
    const second = await readNewAccessLines(file, 1_030_000);
    expect(second).toMatchObject({ primed: true, windowSeconds: 30 });
    expect((second as any).lines).toHaveLength(1);
    await rename(file, file + ".1");
    await writeFile(file, line("/api/portal", 200, 0.3));
    const third = await readNewAccessLines(file, 1_060_000);
    expect((third as any).lines).toHaveLength(1);
    expect(parseAccessLine((third as any).lines[0])?.path).toBe("/api/portal");
  });

  it("reports an unmounted log as unavailable instead of empty success", async () => {
    const save = vi.fn();
    await expect(collectPortalAccess(save, "/nonexistent/portal-access.json")).resolves.toEqual({ available: false, groups: 0 });
    expect(save).not.toHaveBeenCalled();
  });
});
