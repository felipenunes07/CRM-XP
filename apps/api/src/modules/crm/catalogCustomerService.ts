import { createClient } from '@supabase/supabase-js';
import type { CatalogCustomer, CatalogCustomerMatch, CatalogCustomerPage, CatalogCustomerUpdate } from '@olist-crm/shared';
import { env } from '../../lib/env.js';
import { HttpError } from '../../lib/httpError.js';
import { pool } from '../../db/client.js';
import { getSupabaseUrl } from '../platform/supabaseAdmin.js';
import { recentCatalogOrders } from './catalogLoyaltyService.js';
import { activeCatalogCoupon, usableCampaignSql } from './catalogCouponSelection.js';

const sharedCatalogUrl = 'https://gxvxgpwdgkeskttasrfz.supabase.co';

export function catalogClient() {
  let url = env.CATALOG_SUPABASE_URL;
  let key = env.CATALOG_SUPABASE_SERVICE_ROLE_KEY;
  if (!url && !key && getSupabaseUrl().replace(/\/$/, '') === sharedCatalogUrl) {
    url = sharedCatalogUrl;
    key = env.SUPABASE_SERVICE_ROLE_KEY;
  }
  if (!url || !key) {
    throw new HttpError(503, 'Configure a integração do Orçamento Fácil no servidor do CRM.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(15_000) }) },
  });
}

async function withCustomerNames(rows: CatalogCustomer[]): Promise<CatalogCustomer[]> {
  const codes = [...new Set(rows.flatMap(row => row.customer_code ? [row.customer_code] : []))];
  if (!codes.length) return rows;
  const { rows: customers } = await pool.query<{ customer_code: string; display_name: string }>(
    'SELECT customer_code, display_name FROM customers WHERE customer_code = ANY($1::text[])', [codes]);
  const names = new Map(customers.map(row => [row.customer_code, row.display_name]));
  return rows.map(row => ({ ...row, customer_name: names.get(row.customer_code || '') || null }));
}

export async function listCatalogCustomers(input: { search: string; unlinked: boolean; page: number; table?: string }): Promise<CatalogCustomerPage> {
  let query = catalogClient().from('catalog_customers').select('*', { count: 'exact' });
  // Somente texto: nunca interpolar operadores PostgREST fornecidos pelo usuário.
  const search = input.search.replace(/[^\p{L}\p{N}@. +_-]/gu, '').trim().slice(0, 120);
  if (search) query = query.or(['full_name', 'company', 'email', 'phone', 'customer_code'].map(field => `${field}.ilike.%${search}%`).join(','));
  if (input.unlinked) query = query.is('customer_code', null);
  if (input.table) {
    query = /^[1-5]$/.test(input.table)
      ? query.is('price_column', null).eq('price_tier', Number(input.table))
      : query.eq('price_column', input.table);
  }
  const { data, count, error } = await query.order('created_at', { ascending: false }).order('id')
    .range((input.page - 1) * 50, input.page * 50 - 1);
  if (error) throw new HttpError(502, 'Não foi possível consultar os cadastros do Orçamento Fácil.');
  const items = await withCustomerNames(data as CatalogCustomer[]);
  if (items.length) {
    const { rows } = await pool.query(`SELECT s.account_id, c.code, c.benefit_value AS "column", c.ends_at AS "endsAt"
      FROM catalog_coupon_selections s JOIN catalog_campaigns c ON c.id=s.campaign_id
      WHERE s.account_id=ANY($1::uuid[]) AND ${usableCampaignSql}`, [items.map(item => item.id)]);
    const coupons = new Map(rows.map(({account_id, code, column, endsAt}) => [account_id, {code, column, endsAt}]));
    for (const item of items) item.activeCoupon = coupons.get(item.id);
  }
  return { items, serverNow: new Date().toISOString(), total: count || 0, page: input.page, pageSize: 50 };
}

export async function updateCatalogCustomer(id: string, input: CatalogCustomerUpdate, actorId: string): Promise<CatalogCustomer> {
  const client = catalogClient();
  const code = input.customerCode?.trim().toUpperCase() || null;
  let crmId: string | null = null;
  if (code) {
    const { rows: [customer] } = await pool.query<{ id: string }>('SELECT id FROM customers WHERE customer_code = $1', [code]);
    if (!customer) throw new HttpError(400, 'CL não encontrado no CRM. Confira o código antes de vincular.');
    crmId = customer.id;
  }
  const { data, error } = await client.from('catalog_customers').update({
    price_tier: input.priceTier, customer_code: code, updated_by: actorId,
    price_column: input.priceColumn ?? null, pricing_mode: 'manual',
    ...(!code || input.confirmContact ? { crm_customer_id: crmId } : {}),
    ...(input.confirmContact ? { contact_confirmed_at: new Date().toISOString() } : {}),
  }).eq('id', id).eq('updated_at', input.updatedAt).select('*').maybeSingle();
  if (error?.message === 'catalog_contact_confirmation_required') {
    throw new HttpError(400, 'Confirme o contato do cliente antes de salvar o vínculo ou liberar uma tabela diferenciada.');
  }
  if (error) throw new HttpError(502, 'Não foi possível salvar a tabela do cliente.');
  if (!data) throw new HttpError(409, 'Este cadastro foi alterado por outra pessoa. Atualize a lista antes de salvar.');
  return (await withCustomerNames([data as CatalogCustomer]))[0]!;
}

export async function deleteCatalogCustomer(id: string, updatedAt: string): Promise<void> {
  const { data, error } = await catalogClient().rpc('delete_catalog_login', { account_id: id, expected_version: updatedAt });
  if (error) throw new HttpError(502, 'Não foi possível excluir o cadastro do catálogo.');
  if (!data) throw new HttpError(409, 'O cadastro mudou ou já foi excluído. Atualize a lista.');
}

export async function findCatalogCustomerMatches(search: string): Promise<CatalogCustomerMatch[]> {
  const term = search.trim();
  const digits = /^[-+().\s\d]+$/.test(term) ? term.replace(/\D/g, '') : '';
  const phone = digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
  const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await pool.query<CatalogCustomerMatch>(
    `SELECT id, customer_code AS code, display_name AS name
     FROM customers
     WHERE customer_code IS NOT NULL AND customer_code <> '' AND (
       customer_code ILIKE $2 OR display_name ILIKE $2 OR email ILIKE $2
       OR (length($3) BETWEEN 10 AND 11 AND right(regexp_replace(phone, '[^0-9]', '', 'g'), length($3)) = $3)
     )
     ORDER BY CASE WHEN upper(customer_code) = upper($1) THEN 0
                   WHEN lower(email) = lower($1) OR lower(display_name) = lower($1) THEN 1 ELSE 2 END,
              display_name, customer_code
     LIMIT 10`,
    [term, pattern, phone],
  );
  return rows;
}

type CatalogClient = ReturnType<typeof catalogClient>;
type CatalogAccountRecord = Pick<CatalogCustomer,
  'id' | 'full_name' | 'email' | 'phone' | 'price_tier' | 'customer_code' |
  'price_column' | 'crm_customer_id' | 'pricing_mode' | 'contact_confirmed_at' | 'updated_at' | 'created_at'>;

async function catalogAccountRecord(client: CatalogClient, id: string): Promise<CatalogAccountRecord> {
  const { data, error } = await client.from('catalog_customers')
    .select('id,full_name,email,phone,price_tier,price_column,customer_code,crm_customer_id,pricing_mode,contact_confirmed_at,updated_at,created_at')
    .eq('id', id).maybeSingle();
  if (error) throw new HttpError(503, 'Não foi possível consultar a conta do catálogo.');
  if (!data) throw new HttpError(401, 'Entre na sua conta novamente.');
  return data;
}

export async function authenticatedCatalogAccount(token: string) {
  if (!token) throw new HttpError(401, 'Entre na sua conta para continuar.');
  const client = catalogClient();
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || user?.role !== 'catalog_customer') {
    throw new HttpError(401, 'Entre na sua conta novamente.');
  }
  return { client, account: await catalogAccountRecord(client, user.id) };
}

function confirmedBinding(account: CatalogAccountRecord) {
  const { crm_customer_id: id, customer_code: code, contact_confirmed_at } = account;
  return id && code && contact_confirmed_at ? { id, code } : null;
}

export async function getCurrentCatalogBinding(accountId: string) {
  return confirmedBinding(await catalogAccountRecord(catalogClient(), accountId));
}

export async function catalogCampaignSignups(start: Date, end: Date, page: number) {
  const pageSize = 40;
  const { data, count, error } = await catalogClient().from('catalog_customers')
    .select('id,fullName:full_name,email,phone,createdAt:created_at', { count: 'exact' })
    .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
    .order('created_at', { ascending: false }).order('id').range((page - 1) * pageSize, page * pageSize - 1);
  if (error || count === null) throw new HttpError(502, 'Não foi possível consultar os cadastros do período.');
  return { items: data, total: count, pageSize };
}

export async function getCatalogAccountProfile(token: string) {
  const { account } = await authenticatedCatalogAccount(token);
  const binding = confirmedBinding(account);
  const activeCoupon = await activeCatalogCoupon(account.id);
  return {
    id: account.id, full_name: account.full_name, email: account.email, phone: account.phone,
    customer_code: account.customer_code, price_tier: account.price_tier, price_column: account.price_column ?? null,
    pricing_source: account.pricing_mode === 'manual' || account.price_column || account.price_tier !== 5 ? 'manual' : 'default',
    orders_available: Boolean(binding),
    account_version: account.updated_at,
    active_coupon: activeCoupon,
    server_now: new Date().toISOString(),
  };
}

export async function getCatalogAccountOrders(token: string) {
  const { client, account } = await authenticatedCatalogAccount(token);
  const binding = confirmedBinding(account);
  if (!binding) throw new HttpError(403, 'Seu cadastro ainda precisa ser vinculado pela equipe XP.');
  const orders = await recentCatalogOrders(binding);
  const current = await catalogAccountRecord(client, account.id);
  const checked = confirmedBinding(current);
  if (checked?.id !== binding.id || checked.code !== binding.code ||
      current.contact_confirmed_at !== account.contact_confirmed_at) {
    throw new HttpError(409, 'O vínculo da conta mudou. Abra o histórico novamente.');
  }
  return { orders };
}
