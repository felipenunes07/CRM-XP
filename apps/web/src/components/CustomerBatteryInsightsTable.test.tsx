import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { CustomerBatteryInsightsTable } from "./CustomerBatteryInsightsTable";

describe("battery insights table", () => {
  it("renders battery purchases and opens customer products from the customer button", () => {
    const html = renderToStaticMarkup(<MemoryRouter><CustomerBatteryInsightsTable ranking={[{
      id: "customer-1", customerCode: "CL542", displayName: "Vini Cell", status: "ACTIVE",
      batteryQuantity: 2963, batteryOrderCount: 33, batteryRevenue: 22840.48,
      lastBatteryPurchaseAt: "2026-11-30", state: null, city: null,
    }]} /></MemoryRouter>);
    expect(html).toContain('aria-label="Ver baterias mais compradas por Vini Cell"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="customer-battery-products-customer-1"');
    expect(html).toContain("Vini Cell");
    expect(html).toContain("CL542");
    expect(html).toContain("2.963");
    expect(html).toContain("22.840,48");
    expect(html).toContain("30/11/2026");
    expect(html).toContain("Pedidos com bateria");
    expect(html).toContain("Filtros do ranking de baterias");
    expect(html).toContain('placeholder="Nome ou código"');
    expect(html).toContain('<option value="ATTENTION">Em atenção</option>');
    expect(html).toContain('<option value="INACTIVE">Inativos</option>');
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain("Crescente");
    expect(html).toContain("Decrescente");
  });

  it("explains when there are no battery purchases", () => {
    const html = renderToStaticMarkup(<CustomerBatteryInsightsTable ranking={[]} />);
    expect(html).toContain("Ainda nao encontramos compras de baterias");
    expect(html).not.toContain("<table");
  });
});
