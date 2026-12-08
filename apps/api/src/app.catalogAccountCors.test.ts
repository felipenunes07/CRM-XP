import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

const app = createApp();
const catalogOrigin = "https://www.xpfactory.com.br";

describe("catalog account origins through the full API", () => {
  it.each([
    [catalogOrigin, "/api/catalog-account/orders"],
    [catalogOrigin, "/api/catalog-account/coupons/available"],
    ["https://xpfactory.com.br", "/api/catalog-account/profile"],
  ])("accepts %s on %s and still requires a login", async (origin, path) => {
    const response = await request(app).get(path).set("Origin", origin);
    expect(response.status).toBe(401);
    expect(response.headers["access-control-allow-origin"]).toBe(origin);
    expect(response.headers["cache-control"]).toContain("no-store");
  });

  it.each(["preview", "use", "select", "clear"])("permite POST autenticado do catálogo em cupons/%s", async action => {
    const path = "/api/catalog-account/coupons/" + action;
    const preflight = await request(app).options(path).set("Origin", catalogOrigin)
      .set("Access-Control-Request-Method", "POST").set("Access-Control-Request-Headers", "authorization,content-type");
    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-methods"]).toBe("POST");
    const response = await request(app).post(path).set("Origin", catalogOrigin).send({});
    expect(response.status).toBe(401);
  });

  it("allows the catalog to preflight a history request with its bearer token", async () => {
    const response = await request(app).options("/api/catalog-account/orders")
      .set("Origin", catalogOrigin)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "authorization");
    expect(response.status).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(catalogOrigin);
    expect(response.headers["access-control-allow-methods"]?.split(",")).toContain("GET");
    expect(response.headers["access-control-allow-headers"]).toContain("authorization");
  });

  it.each([
    [catalogOrigin, "/api/catalog-customers"],
    ["https://outro.vercel.app", "/api/catalog-account/orders"],
  ])("rejects %s on %s", async (origin, path) => {
    const response = await request(app).options(path).set("Origin", origin)
      .set("Access-Control-Request-Method", "GET");
    expect(response.status).toBe(403);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
