import type { CatalogLoyaltyPreview, CatalogLoyaltyRules, CatalogLoyaltySettings } from '@olist-crm/shared';
import { z } from 'zod';
import { pool } from '../../db/client.js';
import { HttpError } from '../../lib/httpError.js';

export const catalogLoyaltyRules = z.object({
  enabled: z.boolean(),
  periodDays: z.union([z.literal(90), z.literal(180), z.literal(365), z.null()]),
  thresholds: z.array(z.object({
    tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    minimumCents: z.number().int().positive().max(100_000_000_000),
  }).strict()).max(4),
}).strict().superRefine(({ enabled, thresholds }, ctx) => {
  const sorted = [...thresholds].sort((a, b) => b.tier - a.tier);
  if (enabled && sorted.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['thresholds'], message: 'Preencha pelo menos uma faixa para ativar a fidelidade.' });
  }
  if (sorted.some((row, i) => i > 0 && (row.tier === sorted[i - 1]!.tier || row.minimumCents <= sorted[i - 1]!.minimumCents))) {
    ctx.addIssue({ code: 'custom', path: ['thresholds'], message: 'Cada tabela deve ter uma faixa única. Tabelas mais baratas exigem um valor maior.' });
  }
});

export function qualifyingCatalogTier(rules: CatalogLoyaltyRules, qualifyingCents: number): CatalogLoyaltyPreview['priceTier'] {
  if (!rules.enabled || !Number.isSafeInteger(qualifyingCents)) return 5;
  return rules.thresholds.reduce<CatalogLoyaltyPreview['priceTier']>(
    (best, rule) => qualifyingCents >= rule.minimumCents && rule.tier < best ? rule.tier : best, 5,
  );
}

export async function getCatalogLoyaltySettings(): Promise<CatalogLoyaltySettings> {
  const { rows: [row] } = await pool.query<{ rules: unknown; revision: number }>(
    'SELECT rules, revision FROM catalog_loyalty_settings WHERE singleton',
  );
  if (!row) throw new HttpError(503, 'As regras de fidelidade estão indisponíveis.');
  return { ...catalogLoyaltyRules.parse(row.rules), revision: row.revision };
}

export async function setCatalogLoyaltySettings(rules: CatalogLoyaltyRules, revision: number, actorId: string) {
  const { rows: [row] } = await pool.query<{ revision: number }>(
    `UPDATE catalog_loyalty_settings SET rules = $1::jsonb, revision = revision + 1, updated_at = NOW(), updated_by = $3
     WHERE singleton AND revision = $2 RETURNING revision`,
    [JSON.stringify(rules), revision, actorId],
  );
  if (!row) throw new HttpError(409, 'As regras mudaram. Atualize a página antes de salvar novamente.');
  return { ...rules, revision: row.revision };
}

const localTodaySql = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";

// A situação atual do Olist pode estar ausente de uma venda conciliada com o histórico.
// Arguments are SQL expressions supplied by these modules, never request values.
export function catalogOrdersForBindingSql(id = '$1::uuid', code = '$2', orderNumber?: string) {
  return `
  SELECT chosen.id, chosen.order_number, chosen.order_date, chosen.total_amount, chosen.item_count
  FROM (
    SELECT DISTINCT ON (o.order_number)
      o.id, o.order_number, o.order_date, o.total_amount, o.item_count, o.source_system, o.status
    FROM orders o
    JOIN customers c ON c.id = o.customer_id AND c.customer_code = o.customer_code
    WHERE c.id = ${id} AND c.customer_code = ${code} AND o.order_date <= ${localTodaySql}
      ${orderNumber ? `AND o.order_number = ${orderNumber}` : ''}
      AND o.source_system IN ('olist_v2', 'supabase_2026', 'history_xls')
    ORDER BY o.order_number,
      CASE o.source_system WHEN 'olist_v2' THEN 0 WHEN 'supabase_2026' THEN 1 ELSE 2 END,
      o.order_date DESC, o.id
  ) chosen
  WHERE ((chosen.source_system = 'olist_v2' AND lower(trim(chosen.status)) = 'enviado')
     OR (chosen.source_system IN ('supabase_2026', 'history_xls') AND lower(trim(chosen.status)) = 'valid'))
    AND NOT EXISTS (
      SELECT 1
      FROM resolved_sales_raw current_sale
      WHERE current_sale.source_system = 'olist_v2' AND current_sale.order_number = chosen.order_number
        AND current_sale.customer_code = ${code}
        AND current_sale.sale_date BETWEEN chosen.order_date - 31 AND chosen.order_date + 31
        AND lower(trim(COALESCE(current_sale.order_status, ''))) <> 'enviado'
    )
`;
}
const catalogOrdersSql = catalogOrdersForBindingSql();

export async function previewCatalogLoyalty(
  binding: { id: string; code: string }, rules: CatalogLoyaltyRules,
): Promise<CatalogLoyaltyPreview> {
  const { rows: [row] } = await pool.query<{ qualifying_cents: string; qualifying_orders: number }>(
    `SELECT (GREATEST(COALESCE(SUM(purchase.total_amount), 0), 0) * 100)::bigint::text AS qualifying_cents,
       COUNT(*)::int AS qualifying_orders
       FROM (${catalogOrdersSql}) purchase
       WHERE $3::int IS NULL OR purchase.order_date > ${localTodaySql} - $3::int`,
    [binding.id, binding.code, rules.periodDays],
  );
  const qualifyingCents = Number(row?.qualifying_cents ?? 0);
  if (!Number.isSafeInteger(qualifyingCents)) throw new HttpError(503, 'Não foi possível calcular o faturamento desta conta.');
  return { qualifyingCents, qualifyingOrders: row?.qualifying_orders ?? 0, priceTier: qualifyingCatalogTier(rules, qualifyingCents) };
}

export async function recentCatalogOrders(binding: { id: string; code: string }) {
  const { rows } = await pool.query<{
    number: string; date: string; total_cents: string; item_count: number;
    items: { description: string; sku: string | null; quantity: number; unitPriceCents: number; lineTotalCents: number }[];
  }>(
    `WITH recent AS (
       SELECT * FROM (${catalogOrdersSql}) purchase
       WHERE total_amount > 0
       ORDER BY order_date DESC, order_number DESC LIMIT 8
     )
     SELECT order_number AS number, order_date::text AS date, (total_amount * 100)::bigint::text AS total_cents, item_count,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'description', oi.item_description, 'sku', oi.sku, 'quantity', oi.quantity,
           'unitPriceCents', (oi.unit_price * 100)::bigint, 'lineTotalCents', (oi.line_total * 100)::bigint
         ) ORDER BY oi.created_at, oi.id)
         FROM order_items oi WHERE oi.order_id = recent.id
       ), '[]'::jsonb) AS items
     FROM recent ORDER BY order_date DESC, order_number DESC`,
    [binding.id, binding.code],
  );
  return rows.map(row => ({
    number: row.number, date: row.date, totalCents: Number(row.total_cents), itemCount: row.item_count, items: row.items,
  }));
}
