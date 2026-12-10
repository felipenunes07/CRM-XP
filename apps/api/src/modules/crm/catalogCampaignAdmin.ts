import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { catalogCampaignTables, type CatalogCampaign, type CatalogCampaignReport } from '@olist-crm/shared';
import { pool } from '../../db/client.js';
import { HttpError } from '../../lib/httpError.js';
import { requirePermission, requireRole } from '../platform/authMiddleware.js';
import { catalogClient, catalogCampaignSignups, getCurrentCatalogBinding } from './catalogCustomerService.js';
import { catalogOrdersForBindingSql } from './catalogLoyaltyService.js';

import { describeQuoteLines, storedItems } from './catalogQuoteLines.js';

export const catalogCampaignAdminRoutes = Router();
const manage = [requirePermission('commercial.manage'), requireRole(['ADMIN', 'MANAGER'])];
const uuid = z.string().uuid();
const revision = z.number().int().min(0);
const date = z.string().datetime({ offset: true }).nullish().transform(value => value ?? null);
const draft = z.object({
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,39}$/, 'Use de 3 a 40 letras, números, hífens ou sublinhados.'),
  benefitType: z.literal('table').nullable().default(null),
  benefitValue: z.enum(catalogCampaignTables).nullable().default(null),
  startsAt: date, endsAt: date, signupStartsAt: date, signupEndsAt: date,
});
const liveLocalSql = `to_char(live_started_at AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI')`;
const columns = `id,name,code,status,${liveLocalSql} AS "liveLocal",benefit_type AS "benefitType",benefit_value AS "benefitValue",
  starts_at AS "startsAt",ends_at AS "endsAt",signup_starts_at AS "signupStartsAt",signup_ends_at AS "signupEndsAt",revision`;
const wrap = (fn: RequestHandler): RequestHandler => async (req, res, next) => {
  try { await fn(req, res, next); } catch (error) {
    next((error as { code?: string })?.code === '23505' ? new HttpError(409, 'Este código ou pedido já está vinculado a outra campanha ou orçamento.') : error);
  }
};
function validateDraft(input: z.infer<typeof draft>, activating: boolean) {
  const { benefitType: kind, benefitValue: value, startsAt, endsAt, signupStartsAt, signupEndsAt } = input;
  if ((kind !== null || value !== null) && (kind !== 'table' || !value || !catalogCampaignTables.includes(value)))
    throw new HttpError(400, 'Selecione uma das tabelas disponíveis para o cupom.');
  if (activating && (!value || !startsAt || !endsAt))
    throw new HttpError(400, 'Escolha a tabela e a validade antes de ativar.');
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt))
    throw new HttpError(400, 'A validade deve terminar depois do início.');
  if (activating && endsAt && Date.parse(endsAt) <= Date.now())
    throw new HttpError(400, 'O período de validade já terminou.');
  if (activating && Boolean(signupStartsAt) !== Boolean(signupEndsAt))
    throw new HttpError(400, 'Preencha as duas datas da oferta automática.');
  if (signupStartsAt && signupEndsAt && Date.parse(signupStartsAt) >= Date.parse(signupEndsAt))
    throw new HttpError(400, 'Confira o intervalo dos novos cadastros.');
  if (activating && signupEndsAt && endsAt && Date.parse(signupEndsAt) > Date.parse(endsAt))
    throw new HttpError(400, 'O período de novos cadastros deve terminar até o vencimento do cupom.');
}
const fields = (v: z.infer<typeof draft>) => [v.name, v.code, v.benefitType, v.benefitValue, v.startsAt, v.endsAt, v.signupStartsAt, v.signupEndsAt];
const conflict = () => new HttpError(409, 'A campanha mudou. Atualize a página antes de continuar.');

catalogCampaignAdminRoutes.get('/', wrap(async (_req, res) => {
  const { rows } = await pool.query(`SELECT ${columns} FROM catalog_campaigns ORDER BY created_at DESC, id`);
  res.json({ items: rows });
}));
catalogCampaignAdminRoutes.post('/', ...manage, wrap(async (req, res) => {
  const v = draft.strict().parse(req.body);
  validateDraft(v, false);
  const { rows } = await pool.query(`INSERT INTO catalog_campaigns
    (name,code,benefit_type,benefit_value,starts_at,ends_at,signup_starts_at,signup_ends_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${columns}`, fields(v));
  res.status(201).json(rows[0]);
}));
catalogCampaignAdminRoutes.patch('/:id', ...manage, wrap(async (req, res) => {
  const id = uuid.parse(req.params.id);
  const v = draft.extend({ revision }).strict().parse(req.body);
  validateDraft(v, false);
  const { rows } = await pool.query(`UPDATE catalog_campaigns SET name=$1,code=$2,benefit_type=$3,benefit_value=$4,
    starts_at=$5,ends_at=$6,signup_starts_at=$7,signup_ends_at=$8,revision=revision+1
    WHERE id=$9 AND revision=$10 AND status='draft' RETURNING ${columns}`, [...fields(v), id, v.revision]);
  if (!rows.length) throw conflict();
  res.json(rows[0]);
}));
for (const action of ['activate','pause'] as const) {
  catalogCampaignAdminRoutes.post(`/:id/${action}`, ...manage, wrap(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const v = z.object({ revision }).strict().parse(req.body);
    const { rows: [c] } = await pool.query<CatalogCampaign>(`SELECT ${columns} FROM catalog_campaigns WHERE id=$1`, [id]);
    if (!c) throw new HttpError(404, 'Campanha não encontrada.');
    if (c.revision !== v.revision || (action === 'pause') !== (c.status === 'active')) throw conflict();
    if (action === 'activate') validateDraft(c, true);
    const { rows } = await pool.query(`UPDATE catalog_campaigns SET status=$1,revision=revision+1
      WHERE id=$2 AND revision=$3 RETURNING ${columns}`, [action === 'activate' ? 'active' : 'paused', id, v.revision]);
    if (!rows.length) throw conflict();
    res.json(rows[0]);
  }));
}

const attributedOrder = catalogOrdersForBindingSql('u.order_customer_id', 'u.order_customer_code', 'u.order_number');
catalogCampaignAdminRoutes.get('/:id/claims', wrap(async (req, res) => {
  const id = uuid.parse(req.params.id);
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page);
  const pageSize = 40;
  const { rows: [result] } = await pool.query(`WITH claims AS (
    SELECT account_id AS "accountId",full_name AS "fullName",email,phone,claimed_at AS "claimedAt"
    FROM catalog_coupon_claims WHERE campaign_id=$1
  ) SELECT COUNT(*)::int AS total, COALESCE((SELECT jsonb_agg(p ORDER BY p."claimedAt" DESC,p."accountId")
    FROM (SELECT * FROM claims ORDER BY "claimedAt" DESC,"accountId" LIMIT $2 OFFSET $3) p),'[]'::jsonb) AS items FROM claims`,
    [id, pageSize, (page - 1) * pageSize]);
  res.json({ ...result, pageSize });
}));
catalogCampaignAdminRoutes.get('/:id/signups', wrap(async (req, res) => {
  const id = uuid.parse(req.params.id);
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page);
  const { rows: [c] } = await pool.query<{ signup_starts_at: Date | null; signup_ends_at: Date | null }>(
    'SELECT coalesce(signup_starts_at,starts_at) AS signup_starts_at, coalesce(signup_ends_at,ends_at) AS signup_ends_at FROM catalog_campaigns WHERE id=$1', [id]);
  if (!c) throw new HttpError(404, 'Campanha não encontrada.');
  if (!c.signup_starts_at || !c.signup_ends_at) throw new HttpError(400, 'Esta campanha não possui um intervalo de novos cadastros.');
  res.json(await catalogCampaignSignups(c.signup_starts_at, c.signup_ends_at, page));
}));
catalogCampaignAdminRoutes.put('/:id/live-time', ...manage, wrap(async (req, res) => {
  const local = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).refine(value => {
    const ts = Date.parse(value + 'Z');
    return Number.isFinite(ts) && new Date(ts).toISOString().slice(0,16) === value;
  }).nullable();
  const { value, previous } = z.object({ value: local, previous: local }).strict().parse(req.body);
  const { rows } = await pool.query(`UPDATE catalog_campaigns SET live_started_at=$2::timestamp AT TIME ZONE 'America/Sao_Paulo'
    WHERE id=$1 AND ${liveLocalSql} IS NOT DISTINCT FROM $3 RETURNING ${columns}`, [uuid.parse(req.params.id), value, previous]);
  if (!rows.length) throw conflict();
  res.json(rows[0]);
}));

catalogCampaignAdminRoutes.get('/live-slots', wrap(async (_req, res) => {
  const { rows } = await pool.query(`WITH lives AS (
    SELECT c.id, c.live_started_at AT TIME ZONE 'America/Sao_Paulo' AS local_start,
      (SELECT COUNT(*) FROM catalog_coupon_claims WHERE campaign_id=c.id) AS activations,
      COUNT(u.id) AS quotes, COUNT(DISTINCT u.account_id) FILTER (WHERE sale.total_amount>0) AS buyers
    FROM catalog_campaigns c LEFT JOIN catalog_coupon_uses u ON u.campaign_id=c.id
    LEFT JOIN LATERAL (${attributedOrder}) sale ON u.order_number IS NOT NULL
      AND sale.order_date >= (u.used_at AT TIME ZONE 'America/Sao_Paulo')::date
    WHERE c.status <> 'draft' AND c.ends_at <= now() AND c.live_started_at <= c.ends_at
    GROUP BY c.id
  ) SELECT extract(dow from local_start)::int AS weekday, extract(hour from local_start)::int AS hour,
    COUNT(*)::int AS lives, SUM(activations)::int AS activations, SUM(quotes)::int AS quotes, SUM(buyers)::int AS buyers
    FROM lives GROUP BY weekday,hour ORDER BY SUM(buyers)::numeric/COUNT(*) DESC,COUNT(*) DESC,weekday,hour`);
  res.json({items: rows});
}));

catalogCampaignAdminRoutes.get('/:id/uses', wrap(async (req, res) => {
  const id = uuid.parse(req.params.id);
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page);
  const pageSize = 40;
  const { rows: [result] } = await pool.query<CatalogCampaignReport>(`WITH outcomes AS (
    SELECT u.id,u.account_id,u.full_name AS "fullName",u.email,u.phone,COALESCE(u.order_customer_code,u.customer_code) AS "customerCode",
      u.share_requested_at AS "shareRequestedAt", u.quote_number AS "quoteNumber",u.quote_id AS "quoteId",u.used_at AS "usedAt",u.discount_cents AS "discountCents",u.total_cents AS "totalCents",
      u.order_number AS "orderNumber",(sale.total_amount*100)::bigint AS "saleCents"
    FROM catalog_coupon_uses u LEFT JOIN LATERAL (${attributedOrder}) sale ON u.order_number IS NOT NULL
      AND sale.total_amount > 0 AND sale.order_date >= (u.used_at AT TIME ZONE 'America/Sao_Paulo')::date
    WHERE u.campaign_id=$1
  ) SELECT COUNT(*)::int AS total, COUNT(DISTINCT account_id)::int AS users, COALESCE(sum("totalCents"),0)::text AS "quotedCents",
    (SELECT COUNT(*)::int FROM catalog_coupon_claims WHERE campaign_id=$1) AS "claimedAccounts",
    COUNT(DISTINCT account_id) FILTER (WHERE "saleCents" > 0)::int AS buyers,
    COALESCE((SELECT jsonb_agg(to_jsonb(p) - 'account_id' ORDER BY p."usedAt" DESC,p.id) FROM
      (SELECT * FROM outcomes ORDER BY "usedAt" DESC,id LIMIT $2 OFFSET $3) p),'[]'::jsonb) AS items FROM outcomes`,
    [id, pageSize, (page - 1)*pageSize]);
  res.json({ ...result, page, pageSize });
}));

catalogCampaignAdminRoutes.get('/:id/uses/:useId/items', wrap(async (req, res) => {
  const { rows: [use] } = await pool.query(`SELECT u.quote_lines, u.quote_id, u.quote_number, u.total_cents, u.subtotal_cents, c.code
    FROM catalog_coupon_uses u JOIN catalog_campaigns c ON c.id=u.campaign_id
    WHERE u.campaign_id=$1 AND u.id=$2`, [uuid.parse(req.params.id), uuid.parse(req.params.useId)]);
  if (!use) throw new HttpError(404, 'Orçamento não encontrado nesta campanha.');
  if (use.quote_lines) return void res.json({ items: use.quote_lines });
  const {data, error} = await catalogClient().from('orcamentos').select('numero,total,items').eq('id', use.quote_id).maybeSingle();
  if (error) throw new HttpError(502, 'Não foi possível consultar os itens no catálogo.');
  const lines = storedItems.safeParse(data?.items);
  if (!data || !lines.success || data.numero !== use.quote_number || lines.data[0]?.couponCode !== use.code ||
      Math.round(Number(data.total) * 100) !== Number(use.total_cents))
    throw new HttpError(404, 'Os itens deste orçamento antigo estão indisponíveis.');
  const items = describeQuoteLines(lines.data);
  if (items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0) !== Number(use.subtotal_cents))
    throw new HttpError(409, 'Os itens do catálogo divergem do orçamento registrado.');
  res.json({ items });
}));

async function useBinding(campaignId: string, useId: string) {
  const { rows: [u] } = await pool.query<{ account_id: string; crm_customer_id: string | null; customer_code: string | null; used_at: Date }>(
    'SELECT account_id,crm_customer_id,customer_code,used_at FROM catalog_coupon_uses WHERE campaign_id=$1 AND id=$2', [campaignId, useId]);
  if (!u) throw new HttpError(404, 'Uso de cupom não encontrado.');
  if (u.crm_customer_id && u.customer_code) return { id: u.crm_customer_id, code: u.customer_code, usedAt: u.used_at };
  const binding = await getCurrentCatalogBinding(u.account_id);
  if (!binding) throw new HttpError(409, 'Vincule o cadastro ao CL e confira o contato para selecionar um pedido.');
  return { ...binding, usedAt: u.used_at };
}
const useDate = "(($3::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date)";
catalogCampaignAdminRoutes.get('/:id/uses/:useId/orders', ...manage, wrap(async (req, res) => {
  const b = await useBinding(uuid.parse(req.params.id), uuid.parse(req.params.useId));
  const search = z.string().trim().max(80).default('').parse(req.query.search);
  const { rows } = await pool.query(`SELECT order_number AS number,order_date::text AS date, (total_amount*100)::bigint AS "totalCents"
    FROM (${catalogOrdersForBindingSql()}) eligible WHERE order_date >= ${useDate} AND total_amount>0
    AND ($4='' OR strpos(lower(order_number),lower($4))>0)
    AND NOT EXISTS(SELECT 1 FROM catalog_coupon_uses u WHERE u.order_customer_id=$1 AND u.order_number=eligible.order_number)
    ORDER BY order_date DESC, order_number DESC LIMIT 30`, [b.id,b.code,b.usedAt,search]);
  res.json({ items: rows.map(o => ({ ...o, totalCents: Number(o.totalCents) })), customerCode: b.code });
}));
catalogCampaignAdminRoutes.post('/:id/uses/:useId/order', ...manage, wrap(async (req, res) => {
  const campaignId = uuid.parse(req.params.id), useId = uuid.parse(req.params.useId);
  const { orderNumber } = z.object({ orderNumber: z.string().trim().min(1).max(100) }).strict().parse(req.body);
  const b = await useBinding(campaignId, useId);
  const { rowCount } = await pool.query(`UPDATE catalog_coupon_uses u SET order_number=e.order_number,order_customer_id=$1,order_customer_code=$2
    FROM (${catalogOrdersForBindingSql('$1::uuid','$2','$4')}) e
    WHERE e.order_date >= ${useDate} AND e.total_amount>0 AND u.id=$5 AND u.campaign_id=$6
    AND (u.order_number IS NULL OR (u.order_number=$4 AND u.order_customer_id=$1))`,
    [b.id,b.code,b.usedAt,orderNumber,useId,campaignId]);
  if (!rowCount) throw new HttpError(409, 'Confira o vínculo e selecione uma venda concluída deste cliente a partir do uso do cupom.');
  res.sendStatus(204);
}));
catalogCampaignAdminRoutes.delete('/:id/uses/:useId/order', ...manage, wrap(async (req, res) => {
  const { orderNumber } = z.object({ orderNumber: z.string().trim().min(1).max(100) }).strict().parse(req.body);
  const { rowCount } = await pool.query(`UPDATE catalog_coupon_uses SET order_number=NULL,order_customer_id=NULL,order_customer_code=NULL
    WHERE campaign_id=$1 AND id=$2 AND order_number=$3`, [uuid.parse(req.params.id),uuid.parse(req.params.useId),orderNumber]);
  if (!rowCount) throw conflict();
  res.sendStatus(204);
}));
