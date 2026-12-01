import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getProductsMock, verifyTokenMock } = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://test:test@127.0.0.1:5432/test";
  process.env.JWT_SECRET = "customer-products-test-secret";
  return { getProductsMock: vi.fn(), verifyTokenMock: vi.fn() };
});
vi.mock("./modules/crm/customerService.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./modules/crm/customerService.js")>(),
  getCustomerInsightProducts: getProductsMock,
}));
vi.mock("./modules/platform/authService.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./modules/platform/authService.js")>(),
  verifyToken: verifyTokenMock,
}));
import { createApp } from "./app.js";

const customerId = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  vi.resetAllMocks();
  verifyTokenMock.mockResolvedValue({ role: "SELLER", appRole: "vendas", permissions: ["commercial.customers.view"] });
});

describe("customer insight products endpoint", () => {
  it.each(["battery", "doc"])("loads %s products for the selected customer", async (family) => {
    getProductsMock.mockResolvedValue({ products: [] });
    const response = await request(createApp()).get(`/api/customer-insights/${family}/${customerId}/products`).auth("test", { type: "bearer" });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ products: [] });
    expect(getProductsMock).toHaveBeenCalledWith(customerId, family);
  });

  it.each([`battery/not-a-uuid`, `other/${customerId}`])("rejects invalid parameters: %s", async (path) => {
    const response = await request(createApp()).get(`/api/customer-insights/${path}/products`).auth("test", { type: "bearer" });
    expect(response.status).toBe(400);
    expect(getProductsMock).not.toHaveBeenCalled();
  });

  it("requires authentication and permission to view customers", async () => {
    const url = `/api/customer-insights/battery/${customerId}/products`;
    expect((await request(createApp()).get(url)).status).toBe(401);
    verifyTokenMock.mockResolvedValue({ role: "SELLER", appRole: "vendas", permissions: [] });
    expect((await request(createApp()).get(url).auth("test", { type: "bearer" })).status).toBe(403);
    expect(getProductsMock).not.toHaveBeenCalled();
  });
});
