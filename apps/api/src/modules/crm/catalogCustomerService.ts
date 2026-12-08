import { createClient } from '@supabase/supabase-js';
import type { CatalogCustomer, CatalogCustomerMatch, CatalogCustomerPage, CatalogCustomerUpdate } from '@olist-crm/shared';
import { env } from '../../lib/env.js';
import { HttpError } from '../../lib/httpError.js';
import { pool } from '../../db/client.js';
import { getSupabaseUrl } from '../platform/supabaseAdmin.js';

const sharedCatalogUrl = 'https://gxvxgpwdgkeskttasrfz.supabase.co';

function catalogClient() {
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

export async function listCatalogCustomers(input: { search: string; unlinked: boolean; page: number }): Promise<CatalogCustomerPage> {
  let query = catalogClient().from('catalog_customers').select('*', { count: 'exact' });
  // Somente texto: nunca interpolar operadores PostgREST fornecidos pelo usuário.
  const search = input.search.replace(/[^\p{L}\p{N}@. +_-]/gu, '').trim().slice(0, 120);
  if (search) query = query.or(['full_name', 'company', 'email', 'phone', 'customer_code'].map(field => `${field}.ilike.%${search}%`).join(','));
  if (input.unlinked) query = query.is('customer_code', null);
  const { data, count, error } = await query.order('created_at', { ascending: false }).order('id')
    .range((input.page - 1) * 50, input.page * 50 - 1);
  if (error) throw new HttpError(502, 'Não foi possível consultar os cadastros do Orçamento Fácil.');
  return { items: await withCustomerNames(data as CatalogCustomer[]), total: count || 0, page: input.page, pageSize: 50 };
}

export async function updateCatalogCustomer(id: string, input: CatalogCustomerUpdate, actorId: string): Promise<CatalogCustomer> {
  const client = catalogClient();
  const code = input.customerCode?.trim().toUpperCase() || null;
  if (code) {
    const { rows } = await pool.query('SELECT id FROM customers WHERE customer_code = $1', [code]);
    if (!rows.length) throw new HttpError(400, 'CL não encontrado no CRM. Confira o código antes de vincular.');
  }
  const { data, error } = await client.from('catalog_customers').update({
    price_tier: input.priceTier, customer_code: code, updated_by: actorId,
    ...(input.confirmContact ? { contact_confirmed_at: new Date().toISOString() } : {}),
  }).eq('id', id).eq('updated_at', input.updatedAt).select('*').maybeSingle();
  if (error?.message === 'catalog_contact_confirmation_required') {
    throw new HttpError(400, 'Confirme o contato do cliente antes de salvar o vínculo ou liberar uma tabela diferenciada.');
  }
  if (error) throw new HttpError(502, 'Não foi possível salvar a tabela do cliente.');
  if (!data) throw new HttpError(409, 'Este cadastro foi alterado por outra pessoa. Atualize a lista antes de salvar.');
  return (await withCustomerNames([data as CatalogCustomer]))[0]!;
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
