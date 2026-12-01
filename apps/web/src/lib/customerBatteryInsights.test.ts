import type { CustomerBatteryInsightListItem } from "@olist-crm/shared";
import { describe, expect, it } from "vitest";
import { filterBatteryInsights, type BatteryInsightSortKey } from "./customerBatteryInsights";

const ranking: CustomerBatteryInsightListItem[] = [
  { id: "a", customerCode: "CL001", displayName: "Álvaro", status: "ACTIVE", batteryQuantity: 10, batteryOrderCount: 3, batteryRevenue: 500, lastBatteryPurchaseAt: "2026-11-30", state: null, city: null },
  { id: "b", customerCode: "KH002", displayName: "Beatriz", status: "ATTENTION", batteryQuantity: 2, batteryOrderCount: 12, batteryRevenue: 1000, lastBatteryPurchaseAt: "2026-10-15", state: null, city: null },
  { id: "c", customerCode: "CL003", displayName: "Carlos", status: "INACTIVE", batteryQuantity: 200, batteryOrderCount: 2, batteryRevenue: 20, lastBatteryPurchaseAt: null, state: null, city: null },
  { id: "d", customerCode: "CL004", displayName: "Dora", status: "INACTIVE", batteryQuantity: 10, batteryOrderCount: 5, batteryRevenue: 600, lastBatteryPurchaseAt: "2025-12-15", state: null, city: null },
];
const defaultSort = { key: "batteryQuantity", direction: "desc" } as const;

describe("battery ranking filters", () => {
  it("searches names without case or accents and also searches customer codes", () => {
    expect(filterBatteryInsights(ranking, " ALVARO ", "", defaultSort).map(row => row.id)).toEqual(["a"]);
    expect(filterBatteryInsights(ranking, "kh002", "", defaultSort).map(row => row.id)).toEqual(["b"]);
  });

  it("filters active, attention and inactive customers, combining search and status", () => {
    expect(filterBatteryInsights(ranking, "", "ACTIVE", defaultSort).map(row => row.id)).toEqual(["a"]);
    expect(filterBatteryInsights(ranking, "", "ATTENTION", defaultSort).map(row => row.id)).toEqual(["b"]);
    expect(filterBatteryInsights(ranking, "", "INACTIVE", defaultSort).map(row => row.id)).toEqual(["c", "d"]);
    expect(filterBatteryInsights(ranking, "Dora", "INACTIVE", defaultSort).map(row => row.id)).toEqual(["d"]);
    expect(filterBatteryInsights(ranking, "Dora", "ACTIVE", defaultSort)).toEqual([]);
  });

  it.each([
    ["batteryQuantity", ["b", "d", "a", "c"], ["c", "d", "a", "b"]],
    ["batteryOrderCount", ["c", "a", "d", "b"], ["b", "d", "a", "c"]],
    ["batteryRevenue", ["c", "a", "d", "b"], ["b", "d", "a", "c"]],
    ["displayName", ["a", "b", "c", "d"], ["d", "c", "b", "a"]],
    ["lastBatteryPurchaseAt", ["d", "b", "a", "c"], ["a", "b", "d", "c"]],
    ["status", ["b", "a", "c", "d"], ["c", "d", "a", "b"]],
  ] as Array<[BatteryInsightSortKey, string[], string[]]>)("sorts %s in both directions, keeping missing dates last", (key, ascending, descending) => {
    expect(filterBatteryInsights(ranking, "", "", { key, direction: "asc" }).map(row => row.id)).toEqual(ascending);
    expect(filterBatteryInsights(ranking, "", "", { key, direction: "desc" }).map(row => row.id)).toEqual(descending);
  });

  it("preserves the original ranking and includes customers beyond position 120", () => {
    const all = Array.from({ length: 130 }, (_, index) => ({ ...ranking[0]!, id: String(index), batteryQuantity: index + 1 }));
    const result = filterBatteryInsights(all, "", "", { key: "batteryQuantity", direction: "asc" });
    expect(result).toHaveLength(130);
    expect(result[0]?.batteryQuantity).toBe(1);
    filterBatteryInsights(all, "", "", defaultSort);
    expect(all[0]?.id).toBe("0");
    expect(all[129]?.id).toBe("129");
  });
});
