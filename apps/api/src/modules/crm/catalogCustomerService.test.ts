import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ query: vi.fn(), result: { data: null as unknown, error: null as unknown, count: 0 as number | null },
  update: vi.fn(), eq: vi.fn(), is: vi.fn(), createClient: vi.fn(), authUser: vi.fn(), accountRow: vi.fn(), env: {
    CATALOG_SUPABASE_URL: '', CATALOG_SUPABASE_SERVICE_ROLE_KEY: '',
    SUPABASE_URL: '', VITE_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
  } }));
vi.mock('../../db/client.js', () => ({ pool: { query: mocks.query } }));
vi.mock('../../lib/env.js', () => ({ env: mocks.env }));
vi.mock('@supabase/supabase-js', () => ({ createClient: (...args: unknown[]) => {
  mocks.createClient(...args);
  const builder: Record<string, unknown> = {};
  for (const name of ['from', 'select', 'or', 'order', 'gte', 'lt']) builder[name] = () => builder;
  builder.is = (...values: unknown[]) => { mocks.is(...values); return builder; };
  builder.update = (value: unknown) => { mocks.update(value); return builder; };
  builder.eq = (...values: unknown[]) => { mocks.eq(...values); return builder; };
  builder.auth = { getUser: mocks.authUser };
  builder.maybeSingle = async () => mocks.accountRow();
  builder.range = async () => mocks.result;
  return builder;
} }));
import { catalogCampaignSignups, getCatalogAccountOrders, getCatalogAccountProfile, listCatalogCustomers, updateCatalogCustomer } from './catalogCustomerService.js';

describe('integração de cadastros entre catálogo e CRM', () => {
  beforeEach(() => {
    vi.clearAllMocks(); mocks.result = { data: null, error: null, count: 0 };
    mocks.env.CATALOG_SUPABASE_URL = 'https://catalog.example.com';
    mocks.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = 'server-only';
    mocks.env.SUPABASE_URL = '';
    mocks.env.VITE_SUPABASE_URL = '';
    mocks.env.SUPABASE_SERVICE_ROLE_KEY = '';
    mocks.query.mockResolvedValue({ rows: [{ id: 'crm-id' }] });
    mocks.authUser.mockResolvedValue({ data: { user: { id: 'catalog-a', role: 'catalog_customer' } }, error: null });
    mocks.accountRow.mockReset().mockImplementation(() => mocks.result);
  });
  it('mostra o total de cadastros do período mesmo em uma página parcial e não inventa zero quando falta contagem', async () => {
    const start = new Date('2026-12-09T03:00:00Z'), end = new Date('2026-12-10T03:00:00Z');
    mocks.result = {data: [{id:'ultimo'}], count: 41, error: null};
    expect(await catalogCampaignSignups(start,end,2)).toMatchObject({total:41,pageSize:40});
    mocks.result.count = null;
    await expect(catalogCampaignSignups(start,end,1)).rejects.toMatchObject({statusCode:502});
  });
  it.each(['5', '3', '0', '-1', '-2', '3%', '5%'])('filtra a tabela efetiva %s junto com o vínculo', async table => {
    mocks.result.data = [];
    await listCatalogCustomers({ search: '', page: 1, unlinked: true, table });
    expect(mocks.is).toHaveBeenCalledWith('customer_code', null);
    if (table === '5' || table === '3') {
      expect(mocks.is).toHaveBeenCalledWith('price_column', null);
      expect(mocks.eq).toHaveBeenCalledWith('price_tier', Number(table));
    } else {
      expect(mocks.eq).toHaveBeenCalledWith('price_column', table);
    }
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
    expect(mocks.update).toHaveBeenCalledWith({ price_tier: 3, customer_code: 'CL123', updated_by: 'staff', price_column: null, pricing_mode: 'manual' });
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
    mocks.env.SUPABASE_URL = 'https://gxvxgpwdgkeskttasrfz.supabase.co';
    mocks.env.SUPABASE_SERVICE_ROLE_KEY = 'crm-key';
    await expect(listCatalogCustomers({ search: '', page: 1, unlinked: false })).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
  it('usa a chave do CRM quando os dois aplicativos compartilham o projeto', async () => {
    mocks.env.CATALOG_SUPABASE_URL = '';
    mocks.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = '';
    mocks.env.VITE_SUPABASE_URL = 'https://gxvxgpwdgkeskttasrfz.supabase.co/';
    mocks.env.SUPABASE_SERVICE_ROLE_KEY = 'crm-key';
    mocks.result.data = [];
    await expect(listCatalogCustomers({ search: '', page: 1, unlinked: false })).resolves.toMatchObject({ items: [] });
    expect(mocks.createClient).toHaveBeenCalledWith('https://gxvxgpwdgkeskttasrfz.supabase.co', 'crm-key', expect.any(Object));
  });
  it('não usa a chave do CRM para outro projeto', async () => {
    mocks.env.CATALOG_SUPABASE_URL = '';
    mocks.env.CATALOG_SUPABASE_SERVICE_ROLE_KEY = '';
    mocks.env.SUPABASE_URL = 'https://other.example.com';
    mocks.env.SUPABASE_SERVICE_ROLE_KEY = 'crm-key';
    await expect(listCatalogCustomers({ search: '', page: 1, unlinked: false })).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
  it('fixa o UUID do CRM junto da conferência do vínculo', async () => {
    mocks.result.data = { id: 'catalog-a', customer_code: 'CL123', price_tier: 5 };
    await updateCatalogCustomer('catalog-a', {
      priceTier: 5, customerCode: 'CL123', confirmContact: true, pricingMode: 'manual', updatedAt: 'old',
    }, 'staff');
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      crm_customer_id: 'crm-id', contact_confirmed_at: expect.any(String), pricing_mode: 'manual',
    }));
  });
  it('funcionário e conta sem vínculo fixado não leem pedidos', async () => {
    mocks.authUser.mockResolvedValueOnce({ data: { user: { id: 'staff-a', role: 'authenticated' } }, error: null });
    await expect(getCatalogAccountOrders('staff-token')).rejects.toMatchObject({ statusCode: 401 });
    mocks.result.data = { id: 'catalog-a', customer_code: 'CL123', contact_confirmed_at: 'confirmed' };
    await expect(getCatalogAccountOrders('catalog-token')).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it('restringe a consulta do histórico ao UUID e ao CL do próprio token', async () => {
    mocks.result.data = { id: 'catalog-a', crm_customer_id: 'crm-a', customer_code: 'CL100', contact_confirmed_at: 'proof' };
    const items = [{ description: 'Tela', sku: 'T1', quantity: 2, unitPriceCents: 5125, lineTotalCents: 10250 }];
    mocks.query.mockResolvedValue({ rows: [{ number: 'XP-01', date: '2026-06-02', total_cents: '10250', item_count: 1, items, internal_note: 'private' }] });
    await expect(getCatalogAccountOrders('catalog-token')).resolves.toEqual({
      orders: [{ number: 'XP-01', date: '2026-06-02', totalCents: 10250, itemCount: 1, items }],
    });
    expect(mocks.authUser).toHaveBeenCalledWith('catalog-token');
    expect(mocks.eq).toHaveBeenCalledWith('id', 'catalog-a');
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('LIMIT 8'), ['crm-a', 'CL100']);
  });
  it('descarta pedidos se o vínculo mudou depois da consulta', async () => {
    const old = { id: 'catalog-a', crm_customer_id: 'crm-a', customer_code: 'CL100', contact_confirmed_at: 'previous' };
    mocks.accountRow.mockResolvedValueOnce({ data: old, error: null })
      .mockResolvedValueOnce({ data: { ...old, crm_customer_id: 'crm-b', contact_confirmed_at: 'new' }, error: null });
    mocks.query.mockResolvedValue({ rows: [] });
    await expect(getCatalogAccountOrders('catalog-token')).rejects.toMatchObject({ statusCode: 409 });
  });
  it('mantém +5 manual com vínculo confirmado sem consultar faturamento', async () => {
    mocks.result.data = { id: 'catalog-a', crm_customer_id: 'crm-a', customer_code: 'CL100',
      contact_confirmed_at: 'proof', price_tier: 5, pricing_mode: 'manual' };
    mocks.query.mockResolvedValueOnce({ rows: [] });
    await expect(getCatalogAccountProfile('catalog-token')).resolves.toMatchObject({
      price_tier: 5, pricing_source: 'manual', orders_available: true,
    });
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('catalog_coupon_selections'), ['catalog-a']);
  });
  it('ignora as regras de faturamento e preserva o perfil privado', async () => {
    mocks.result.data = { id: 'catalog-a', crm_customer_id: 'crm-a', customer_code: 'CL100',
      contact_confirmed_at: 'proof', updated_at: 'same', pricing_mode: null, price_tier: 5 };
    const coupon = { code: 'LIVE',name:'Live',column:'4',endsAt:'2027-01-01T00:00:00Z' };
    mocks.query.mockResolvedValueOnce({ rows: [coupon] });
    const profile = await getCatalogAccountProfile('catalog-token');
    expect(profile).toMatchObject({ price_tier: 5, pricing_source: 'default', active_coupon: coupon });
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('catalog_coupon_selections'), ['catalog-a']);
    expect(profile).not.toHaveProperty('crm_customer_id');
    expect(profile).not.toHaveProperty('qualifying_cents');
  });
});
