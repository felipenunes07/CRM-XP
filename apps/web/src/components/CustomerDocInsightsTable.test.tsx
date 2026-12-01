import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CustomerDocInsightsTable } from "./CustomerDocInsightsTable";

describe("DOC insight customer selection", () => {
  it("offers the customer's DOC products instead of navigating to the full profile", () => {
    const html = renderToStaticMarkup(<CustomerDocInsightsTable ranking={[{
      id: "customer-1", customerCode: "CL542", displayName: "Vini Cell", status: "ACTIVE",
      docQuantity: 200, docOrderCount: 3, docRevenue: 2000, lastDocPurchaseAt: "2026-11-30", state: null, city: null,
    }]} />);
    expect(html).toContain('aria-label="Ver DOCs mais comprados por Vini Cell"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="customer-doc-products-customer-1"');
    expect(html).toContain("CL542");
    expect(html).not.toContain('href="/clientes/customer-1"');
  });
});
