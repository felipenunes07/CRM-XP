import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ query: vi.fn(), result: { data: null as unknown, error: null as unknown, count: 0 },
  update: vi.fn(), eq: vi.fn(), env: { CATALOG_SUPABASE_URL: 'https://catalog.example.com', CATALOG_SUPABASE_SERVICE_ROLE_KEY: 'server-only' } }));
vi.mock('../../db/client.js', () => ({ pool: { query: mocks.query } }));
vi.mock('../../lib/env.js', () => ({ env: mocks.env }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => {
  const builder: Record<string, unknown> = {};
  for (const name of ['from', 'select', 'or', 'is', 'order']) builder[name] = () => builder;
  builder.update = (value: unknown) => { mocks.update(value); return builder; };
  builder.eq = (...values: unknown[]) => { mocks.eq(...values); return builder; };
  builder.maybeSingle = async () => mocks.result;
  builder.range = async () => mocks.result;
  return builder;
} }));
import { listCatalogCustomers, updateCatalogCustomer } from './catalogCustomerService.js';

describe('integração de cadastros entre catálogo e CRM', () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.result = { data: null, error: null, count: 0 };
    mocks.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'server-only';
    mocks.query.mockResolvedValue({ rows: [{ id: 'crm-id' }] });
  });
  it('não aceita um CL inexistente nem escreve no catálogo', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    await expect(updateCatalogCustomer('id', { priceTier: 1, customerCode: 'CL999', updatedAt: 'old' }, 'staff')).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('valida o CL no banco do CRM e aplica controle de concorrência', async () => {
    mocks.result.data = { id: 'id', customer_code: null, price_tier: 3 };
    await updateCatalogCustomer('id', { priceTier: 3, customerCode: ' cl123 ', updatedAt: 'version' }, 'staff');
    expect(mocks.query).toHaveBeenCalledWith('SELECT id FROM customers WHERE customer_code = $1', ['CL123']);
    expect(mocks.update).toHaveBeenCalledWith({ price_tier: 3, customer_code: 'CL123', updated_by: 'staff' });
    expect(mocks.eq).toHaveBeenCalledWith('updated_at', 'version');
  });
  it('cadastro modificado por outro operador exige atualização', async () => {
    await expect(updateCatalogCustomer('id', { priceTier: 3, customerCode: null, updatedAt: 'old' }, 'staff')).rejects.toMatchObject({ statusCode: 409 });
  });
  it('falha de rede é apresentada sem expor credenciais', async () => {
    mocks.result.error = { message: 'private backend detail' };
    await expect(listCatalogCustomers({ search: '', page: 1, unlinked: false })).rejects.toMatchObject({ statusCode: 502 });
  });
  it('integração não configurada informa indisponibilidade', async () => {
    mocks.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = '';
    await expect(listCatalogCustomers({ search: '', page: 1, unlinked: false })).rejects.toMatchObject({ statusCode: 503 });
  });
});
