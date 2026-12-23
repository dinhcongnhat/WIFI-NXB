import { expect, test } from "@playwright/test";

test("large monitoring fleets render one page and load only visible history", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const now = Date.now();
  const targets = Array.from({length: 504}, (_, index) => ({
    id: "device-" + index, name: "Device " + index, key: "device-" + index,
    kind: index === 503 ? "host" : index >= 500 ? "service" : "ap",
    quality: "fresh", status: "online", lastSeenAt: new Date(now).toISOString(),
    metadata: { metrics: {
      available: 1, "cpu.percent": 12, "memory.percent": 38,
      ...(index < 500 ? {"clients.count": 2} : {"response.ms": 3}),
    }},
  }));
  const batches: string[][] = [];
  await page.addInitScript(() => {
    localStorage.setItem("token", `audit.${btoa(JSON.stringify({id:"audit", username:"audit", role:"OPERATOR", permissions:{monitor:"view"}, exp:4102444800}))}.audit`);
    localStorage.setItem("username", "audit");
    localStorage.setItem("role", "OPERATOR");
  });
  await page.route("**/api/**", route => {
    const url = new URL(route.request().url());
    const ok = (data: unknown) => route.fulfill({json:{success:true, data}});
    switch (url.pathname) {
      case "/api/auth/me": {
        const user = {id:"audit", username:"audit", role:"OPERATOR", permissions:{monitor:"view"}};
        return route.fulfill({json:{success:true, user, data:user}});
      }
      case "/api/monitor/overview":
        return ok({targets, connections: [], sites: [], collector: {quality:"fresh", at: now}});
      case "/api/monitor/metrics/batch": {
        const pairs = url.searchParams.get("series")?.split(",") || [];
        batches.push(pairs);
        return ok(pairs.map(pair => {
          const [targetId, metric] = pair.split(":");
          const points = Array.from({length:288}, (_, i) => ({
            at: now - (287 - i) * 300000, value: metric === "available" ? 1 : 20 + i % 10,
          }));
          return {targetId, metric, success:true, data:{name:targetId, metric, points, bucketMs:300000, quality:"fresh"}};
        }));
      }
      case "/api/monitor/events/histogram": return ok({buckets:[]});
      default: return ok([]);
    }
  });
  await page.goto("/admin/monitor?tab=devices");
  const search = page.getByLabel("Tìm thiết bị");
  const cards = page.locator('[role="button"]').filter({hasText:"Xem chi tiết"});
  await expect(cards).toHaveCount(24);
  await page.getByRole("button", {name:"Trang sau"}).click();
  await expect(cards.first()).toContainText("Device 24");
  await search.fill("Device 499");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Device 499");
  expect(batches).toHaveLength(0);
  const tabs = page.getByRole("navigation", {name:"Các mục giám sát"});
  await tabs.getByText("Tài nguyên").click();
  await expect.poll(() => batches.at(-1)?.length).toBe(5);
  expect(batches.at(-1)?.every(pair => pair.startsWith("device-503:"))).toBe(true);
  await tabs.getByText("Tổng quan").click();
  await expect.poll(() => batches.at(-1)?.length).toBe(16);
  await expect(page.locator('[aria-label^="Biểu đồ lịch sử"] canvas').first()).toBeVisible();
  expect(errors).toEqual([]);
});
