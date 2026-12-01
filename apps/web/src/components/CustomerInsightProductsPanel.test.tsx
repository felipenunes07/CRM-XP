import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { CustomerInsightProductsPanel } from "./CustomerInsightProductsPanel";

vi.mock("../hooks/useAuth", () => ({ useAuth: () => ({ token: "test-token" }) }));
const customer = { id: "customer-1", displayName: "Vini Cell", customerCode: "CL542" };

describe("expanded customer purchase products", () => {
  it.each(["battery", "doc"] as const)("shows %s products in the order returned by the quantity ranking", (family) => {
    const client = new QueryClient();
    client.setQueryData(["customer-insight-products", family, customer.id], { products: [
      { sku: "IP13", itemDescription: "Produto iPhone 13", quantity: 500, salesAmount: 12345.67, orderCount: 8, lastOrderDate: "2026-11-30" },
      { sku: null, itemDescription: "Produto iPhone 12", quantity: 40, salesAmount: 1000, orderCount: 2, lastOrderDate: null },
    ] });
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><CustomerInsightProductsPanel customer={customer} family={family} /></MemoryRouter></QueryClientProvider>);
    expect(html).toContain(family === "battery" ? "Baterias mais compradas" : "DOCs de carga mais comprados");
    expect(html).toContain("Vini Cell");
    expect(html).toContain("CL542");
    expect(html.indexOf("Produto iPhone 13")).toBeLessThan(html.indexOf("Produto iPhone 12"));
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain("12.345,67");
    expect(html).toContain("30/11/2026");
    expect(html).toContain("Sem SKU");
    expect(html).toContain('href="/clientes/customer-1"');
    expect(html).not.toContain("<dialog");
    expect(html).toContain(`id="customer-${family}-products-customer-1"`);
    client.clear();
  });

  it("explains an empty product history", () => {
    const client = new QueryClient();
    client.setQueryData(["customer-insight-products", "doc", customer.id], { products: [] });
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><CustomerInsightProductsPanel customer={customer} family="doc" /></MemoryRouter></QueryClientProvider>);
    expect(html).toContain("Nenhuma compra de docs de carga encontrada");
    client.clear();
  });
});
