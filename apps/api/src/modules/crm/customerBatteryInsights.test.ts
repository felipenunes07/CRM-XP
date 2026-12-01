import { beforeEach, describe, expect, it, vi } from "vitest";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("../../db/client.js", () => ({ pool: { query: queryMock } }));
import { getCustomerBatteryInsights } from "./customerService.js";

beforeEach(() => queryMock.mockReset());

describe("battery purchase insights", () => {
  it("maps totals and returns the complete ranking for filtering and ordering", async () => {
    queryMock.mockResolvedValueOnce({ rows: [{
      customers_with_battery: "150", battery_orders: "900",
      battery_quantity: "14000", battery_revenue: "180000.50",
    }] }).mockResolvedValueOnce({ rows: [{
      customer_id: "customer-1", customer_code: "CL542", display_name: "Vini Cell",
      status: "ACTIVE", battery_quantity: "700", battery_order_count: "4",
      battery_revenue: "3000.50", last_battery_purchase_at: "2026-11-30",
      state: "SP", city: "São Paulo",
    }] });

    const result = await getCustomerBatteryInsights();

    expect(result.summary).toEqual({
      customersWithBattery: 150, batteryOrders: 900,
      batteryQuantity: 14000, batteryRevenue: 180000.5,
    });
    expect(result.ranking[0]).toEqual({
      id: "customer-1", customerCode: "CL542", displayName: "Vini Cell", status: "ACTIVE",
      batteryQuantity: 700, batteryOrderCount: 4, batteryRevenue: 3000.5,
      lastBatteryPurchaseAt: "2026-11-30", state: "SP", city: "São Paulo",
    });
    const [summarySql, summaryParams] = queryMock.mock.calls[0]!;
    const [rankingSql, rankingParams] = queryMock.mock.calls[1]!;
    expect(summarySql).not.toContain("LIMIT");
    expect(summarySql).toContain("COUNT(DISTINCT o.id)");
    expect(summarySql).toContain("oi.item_description ~* $1");
    expect(summaryParams).toEqual([String.raw`\m(BATERIAS?|BATTERY|BAT)\M`]);
    expect(rankingParams).toEqual(summaryParams);
    expect(rankingSql).toContain("ORDER BY battery_quantity DESC, battery_order_count DESC, battery_revenue DESC, display_name ASC, customer_id ASC");
    expect(rankingSql).not.toContain("LIMIT");
  });

  it("returns zero totals and an empty ranking when there are no battery purchases", async () => {
    queryMock.mockResolvedValue({ rows: [] });
    expect(await getCustomerBatteryInsights()).toEqual({
      summary: { customersWithBattery: 0, batteryOrders: 0, batteryQuantity: 0, batteryRevenue: 0 },
      ranking: [],
    });
  });
});
