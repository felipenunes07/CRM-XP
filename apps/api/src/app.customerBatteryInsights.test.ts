import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getInsightsMock, verifyTokenMock } = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://test:test@127.0.0.1:5432/test";
  process.env.JWT_SECRET = "battery-insights-test-secret";
  return { getInsightsMock: vi.fn(), verifyTokenMock: vi.fn() };
});
vi.mock("./modules/crm/customerService.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./modules/crm/customerService.js")>(),
  getCustomerBatteryInsights: getInsightsMock,
}));
vi.mock("./modules/platform/authService.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./modules/platform/authService.js")>(),
  verifyToken: verifyTokenMock,
}));
import { createApp } from "./app.js";

beforeEach(() => {
  vi.resetAllMocks();
  verifyTokenMock.mockResolvedValue({ role: "SELLER", appRole: "vendas", permissions: ["commercial.customers.view"] });
});

describe("GET /api/customer-insights/battery", () => {
  it("serves the battery summary and ranking to a user with customer access", async () => {
    const data = {
      summary: { customersWithBattery: 1, batteryOrders: 4, batteryQuantity: 70, batteryRevenue: 3000.5 },
      ranking: [],
    };
    getInsightsMock.mockResolvedValue(data);
    const response = await request(createApp()).get("/api/customer-insights/battery").auth("test", { type: "bearer" });
    expect(response.status).toBe(200);
    expect(response.body).toEqual(data);
  });

  it("requires authentication", async () => {
    const response = await request(createApp()).get("/api/customer-insights/battery");
    expect(response.status).toBe(401);
    expect(getInsightsMock).not.toHaveBeenCalled();
  });

  it("requires permission to view customers", async () => {
    verifyTokenMock.mockResolvedValue({ role: "SELLER", appRole: "vendas", permissions: [] });
    const response = await request(createApp()).get("/api/customer-insights/battery").auth("test", { type: "bearer" });
    expect(response.status).toBe(403);
    expect(getInsightsMock).not.toHaveBeenCalled();
  });
});
