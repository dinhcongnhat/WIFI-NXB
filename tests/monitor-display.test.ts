import { expect, it } from "vitest";
import { chartRequest, wifiClientCount } from "@/components/monitor/presentation-state";

it("bounds dashboard history work independently of fleet size", () => {
  const aps = Array.from({ length: 500 }, (_, i) => "ap" + i);
  const ids = ["ap3", "svc1", "svc2", "svc3", ...aps];
  expect(chartRequest("devices", "ap3", ids, ["svc1"])).toBeNull();
  const overview = chartRequest("overview", "ap3", ids, ["svc1","svc2","svc3"])!;
  expect(overview.get("series")?.split(",")).toHaveLength(16);
  expect(overview.get("targetIds")?.split(",")).toHaveLength(8);
  const resources = chartRequest("resources", "ap3", ids, ["svc1"])!;
  expect(resources.get("targetIds")).toBe("ap3");
  expect(resources.get("series")?.split(",")).toHaveLength(5);
});

it("counts WiFi clients once across sites, excluding wired clients and stale APs", () => {
  const target = (kind:string, count:number, siteId:string, quality = "fresh") =>
    ({kind, siteId, connectionId:"c", quality, metadata:{metrics:{"clients.count":count}}});
  expect(wifiClientCount([target("controller", 10, "a"),target("ap", 3, "a"),target("ap", 4, "a"),
    target("ap", 5, "b"),target("ap", 8, "c", "stale")])).toBe(12);
  expect(wifiClientCount([target("ap", 0, "a")])).toBe(0);
  expect(wifiClientCount([target("controller", 10, "a")])).toBeNull();
});

import { availabilityBuckets } from "@/lib/monitor/analytics";

it("retains brief outages and missing cells for daily views", () => {
  const points = [{at:0,value:1},{at:30000,value:0},{at:60000,value:1},{at:300000,value:null}];
  expect(availabilityBuckets(points,86400)).toEqual({bucketMs:300000, points:[{at:0,value:0},{at:300000,value:null}]});
});
