import { describe, expect, it } from "vitest";
import {
  APP_PERMISSIONS,
  ROLE_PERMISSIONS,
  computeEffectivePermissions,
  hasPermission,
  normalizeAppRole,
} from "./permissionService.js";

describe("permissionService", () => {
  it("combines role permissions with individual allow and deny overrides", () => {
    const effective = computeEffectivePermissions({
      role: "vendas",
      overrides: [
        { permissionKey: "finance.view", allowed: true },
        { permissionKey: "commercial.customers.view", allowed: false },
      ],
    });

    expect(effective).toContain("dashboard.view");
    expect(effective).toContain("finance.view");
    expect(effective).not.toContain("commercial.customers.view");
  });

  it("gives admins every declared permission", () => {
    const effective = computeEffectivePermissions({ role: "admin", overrides: [] });

    expect(effective.sort()).toEqual(APP_PERMISSIONS.map((permission) => permission.key).sort());
  });

  it("allows an individual screen to be blocked even for an admin", () => {
    const effective = computeEffectivePermissions({
      role: "admin",
      overrides: [{ permissionKey: "messages.inbox.view", allowed: false }],
    });

    expect(effective).not.toContain("messages.inbox.view");
    expect(effective).toContain("messages.events.view");
    expect(effective).toContain("admin.users.manage");
  });

  it("lets sellers consult credit without changing financial settings", () => {
    expect(ROLE_PERMISSIONS.vendas).toEqual(expect.arrayContaining(ROLE_PERMISSIONS.viewer));
    expect(ROLE_PERMISSIONS.vendas).toContain("commercial.customers.view");
    expect(ROLE_PERMISSIONS.vendas).not.toContain("messages.inbox.view");
    expect(ROLE_PERMISSIONS.vendas).toContain("finance.customers.view");
    expect(ROLE_PERMISSIONS.vendas).not.toContain("finance.manage");
    expect(ROLE_PERMISSIONS.vendas).not.toContain("admin.users.manage");
  });

  it("still honors an explicit denial of customer finance access", () => {
    expect(computeEffectivePermissions({ role: "vendas", overrides: [{ permissionKey: "finance.customers.view", allowed: false }] })).not.toContain("finance.customers.view");
  });

  it("normalizes legacy roles without leaking manager as admin", () => {
    expect(normalizeAppRole("ADMIN")).toBe("admin");
    expect(normalizeAppRole("SELLER")).toBe("vendas");
    expect(normalizeAppRole("MANAGER")).toBe("operacional");
    expect(normalizeAppRole("task_only")).toBe("tarefas");
  });

  it("keeps the task-only role isolated from the rest of the CRM", () => {
    expect(ROLE_PERMISSIONS.tarefas).toEqual(["tasks.view"]);
  });

  it("lets viewers open the customer list without other commercial areas", () => {
    expect(ROLE_PERMISSIONS.viewer).toContain("commercial.customers.view");
    expect(ROLE_PERMISSIONS.viewer).not.toContain("commercial.pipeline.view");
    expect(ROLE_PERMISSIONS.viewer).not.toContain("finance.customers.view");
  });

  it("checks permissions against the effective permission set", () => {
    expect(hasPermission(ROLE_PERMISSIONS.financeiro, "finance.view")).toBe(true);
    expect(hasPermission(ROLE_PERMISSIONS.financeiro, "admin.users.manage")).toBe(false);
  });
  it('separates technical, logistics and financial return authority',()=>{
    expect(ROLE_PERMISSIONS.operacional).toContain('returns.logistics');
    expect(ROLE_PERMISSIONS.operacional).not.toContain('returns.finance');
    expect(ROLE_PERMISSIONS.financeiro).toContain('returns.view');
    expect(ROLE_PERMISSIONS.financeiro).toContain('returns.finance');
    expect(ROLE_PERMISSIONS.financeiro).not.toContain('returns.manage');
    const technician=computeEffectivePermissions({role:'viewer',overrides:[{permissionKey:'returns.view',allowed:true},{permissionKey:'returns.manage',allowed:true}]});
    expect(technician).not.toContain('returns.logistics');expect(technician).not.toContain('returns.finance');
  });
});
