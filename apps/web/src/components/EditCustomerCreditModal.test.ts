import type { CustomerCreditRow } from "@olist-crm/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditCustomerCreditModal, parseBrazilianAmount } from "./EditCustomerCreditModal";
import { CustomerCreditLimitCell, CustomerCreditTermCell } from "./CustomerCreditLimitCell";

const authState = vi.hoisted(() => ({ role: "ADMIN" }));
vi.mock("../hooks/useAuth", () => ({ useAuth: () => ({ token: "fixture", user: { role: authState.role, permissions: ["finance.manage"] } }) }));
afterEach(() => { authState.role = "ADMIN"; });

describe("admin-only credit and payment term editing", () => {
  const row = { id: "row-1", customerId: "customer-1", customerDisplayName: "Cliente", creditLimit: 10000, paymentTerm: 30, riskLevel: "OK", operationalState: "SETTLED", flags: [] } as unknown as CustomerCreditRow;
  function markup() {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
      createElement("div", null,
        createElement(EditCustomerCreditModal, { row, isOpen: true, onClose: () => undefined }),
        createElement(CustomerCreditLimitCell, { row }),
        createElement(CustomerCreditTermCell, { row, status: { label: "Em dia", helper: "", tone: "success", progress: null } }),
      ),
    ));
  }
  it.each(["SELLER", "MANAGER"])("hides every editor for %s even with finance.manage", (role) => {
    authState.role = role;
    const html = markup();
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("Clique para editar");
    expect(html).not.toContain("<input");
  });
  it("shows the credit and term editors for admin", () => {
    const html = markup();
    expect(html).toContain('role="dialog"');
    expect(html).toContain("Clique para editar o limite");
    expect(html).toContain("Clique para editar o prazo");
  });
});

describe("parseBrazilianAmount", () => {
  it("le valores digitados do jeito brasileiro", () => {
    expect(parseBrazilianAmount("300.000")).toBe(300_000);
    expect(parseBrazilianAmount("300000")).toBe(300_000);
    expect(parseBrazilianAmount("R$ 1.500.000,00")).toBe(1_500_000);
    expect(parseBrazilianAmount("1.500,50")).toBe(1_500.5);
    expect(parseBrazilianAmount("50000.5")).toBe(50_000.5);
  });

  it("vazio remove o credito e lixo e invalido", () => {
    expect(parseBrazilianAmount("")).toBeNull();
    expect(parseBrazilianAmount("   ")).toBeNull();
    expect(parseBrazilianAmount("1.2.3,4,5")).toBeUndefined();
  });
});
