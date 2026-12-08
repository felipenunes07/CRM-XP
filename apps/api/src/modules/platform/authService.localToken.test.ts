import { afterEach, describe, expect, it, vi } from "vitest";
const { config, supabaseAuth, query } = vi.hoisted(() => ({
  config: { NODE_ENV: "production" },
  supabaseAuth: { getUser: vi.fn(), signInWithPassword: vi.fn() },
  query: vi.fn(),
}));
vi.mock("../../lib/env.js", () => ({ env: config }));
vi.mock("../../db/client.js", () => ({ pool: { query } }));
vi.mock("./supabaseAdmin.js", () => ({
  createSupabaseAdminClient: vi.fn(), createSupabaseAuthClient: () => ({ auth: supabaseAuth }),
  isSupabaseAdminConfigured: vi.fn(), isSupabaseAuthConfigured: () => true,
}));
import { login, verifyToken } from "./authService.js";

describe("local development authentication", () => {
  afterEach(() => { config.NODE_ENV = "production"; });
  it("rejects the development credential in production", async () => {
    await expect(verifyToken("local-dev-token")).rejects.toMatchObject({ statusCode: 401 });
  });
  it("keeps the development environment usable", async () => {
    config.NODE_ENV = "development";
    await expect(verifyToken("local-dev-token")).resolves.toMatchObject({ appRole: "admin", name: "Administrador Local" });
  });
});

it("rejeita credenciais do catálogo antes de criar um perfil no CRM", async () => {
  const user = { id: "catalog-id", role: "catalog_customer", email: "catalog@catalogo-xp.invalid" };
  supabaseAuth.getUser.mockResolvedValue({ data: { user }, error: null });
  supabaseAuth.signInWithPassword.mockResolvedValue({ data: { user, session: { access_token: "catalog-token" } }, error: null });
  await expect(verifyToken("catalog-token")).rejects.toMatchObject({ statusCode: 401 });
  await expect(login(user.email, "test-password")).rejects.toMatchObject({ statusCode: 401 });
  expect(query).not.toHaveBeenCalled();
});
