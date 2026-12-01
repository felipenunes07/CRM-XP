import { beforeEach, describe, expect, it, vi } from "vitest";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("../../db/client.js", () => ({ pool: { query: queryMock } }));
import { getCustomerInsightProducts } from "./customerService.js";

beforeEach(() => queryMock.mockReset());

describe("products purchased by one customer", () => {
  it.each(["battery", "doc"] as const)("filters %s purchases before grouping and orders every product by quantity descending", async (family) => {
    queryMock.mockResolvedValue({ rows: [{
      sku: "IP13", item_description: "Produto iPhone 13", quantity: "500",
      sales_amount: "12345.67", order_count: "8", last_order_date: "2026-11-30",
    }] });
    const data = await getCustomerInsightProducts("customer-1", family);
    expect(data.products).toEqual([{
      sku: "IP13", itemDescription: "Produto iPhone 13", quantity: 500,
      salesAmount: 12345.67, orderCount: 8, lastOrderDate: "2026-11-30",
    }]);
    const [sql, params] = queryMock.mock.calls[0]!;
    expect(params).toEqual(["customer-1", family === "battery" ? String.raw`\m(BATERIAS?|BATTERY|BAT)\M` : "%DOC DE CARGA%"]);
    expect(sql).toContain(`WHERE o.customer_id = $1\n        AND oi.item_description ${family === "battery" ? "~*" : "ILIKE"} $2`);
    expect(sql).toContain("GROUP BY COALESCE(NULLIF(oi.sku, ''), CONCAT('__desc__', oi.item_description))");
    expect(sql).toContain("COUNT(DISTINCT o.id)");
    expect(sql).toContain("ORDER BY quantity DESC, sales_amount DESC, item_description ASC, sku ASC");
    expect(sql).not.toContain("LIMIT");
  });

  it("handles missing SKUs, dates and an empty purchase history", async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ item_description: "BATERIA IPHONE 13", quantity: "2" }] });
    expect((await getCustomerInsightProducts("customer-1", "battery")).products[0]).toMatchObject({ sku: null, quantity: 2, salesAmount: 0, orderCount: 0, lastOrderDate: null });
    queryMock.mockResolvedValueOnce({ rows: [] });
    expect(await getCustomerInsightProducts("customer-2", "doc")).toEqual({ products: [] });
  });
});
