import { Router, type RequestHandler } from 'express';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { storedItems, describeQuoteLines } from './catalogQuoteLines.js';
import type { CatalogCampaignTable } from '@olist-crm/shared';
import { pool } from '../../db/client.js';
import { HttpError } from '../../lib/httpError.js';
import { env } from '../../lib/env.js';
import { authenticatedCatalogAccount } from './catalogCustomerService.js';
import { loadCouponSheet, priceCoupon } from './catalogCouponPricing.js';
import { usableCampaignSql, selectCatalogCoupon, clearCatalogCoupon } from './catalogCouponSelection.js';

const couponCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,39}$/);
const selectionBody = z.object({code: couponCode}).strict();
const couponCart = z.object({
  code: couponCode,
  catalog: z.enum(['telas','baterias']),
  items: z.array(z.object({ sku: z.string().trim().min(1).max(150), quantity: z.number().int().min(1).max(100000) }).strict())
    .min(1).max(1000).refine(items => new Set(items.map(item => item.sku)).size === items.length, 'SKU duplicado.'),
}).strict();
const couponUse = couponCart.extend({
  quoteId: z.string().uuid(), quoteNumber: z.number().int().min(1).max(2147483647),
  shareRequested: z.boolean().default(false), expectedDiscountCents: z.number().int().nonnegative().safe(), expectedTotalCents: z.number().int().nonnegative().safe(),
}).strict();
type Cart = z.infer<typeof couponCart>;
type Use = z.infer<typeof couponUse>;
type Campaign = { id: string; name: string; code: string; revision: number; benefit_value: CatalogCampaignTable };
type Auth = Awaited<ReturnType<typeof authenticatedCatalogAccount>>;

async function available({account}: Auth) {
  const { rows } = await pool.query(`SELECT code,name,ends_at AS "endsAt" FROM catalog_campaigns c
    WHERE ${usableCampaignSql} AND signup_starts_at <= $1::timestamptz AND signup_ends_at > $1::timestamptz
    ORDER BY ends_at,name,code`, [account.created_at]);
  return { coupons: rows, serverNow: new Date().toISOString() };
}

async function preview({ account }: Auth, cart: Cart) {
  const { rows: [campaign] } = await pool.query<Campaign>(
    `SELECT id,name,code,revision,benefit_value FROM catalog_campaigns c WHERE code=$1 AND ${usableCampaignSql}`, [cart.code]);
  if (!campaign) throw new HttpError(422, 'Cupom indisponível ou fora da validade.');
  const csv = await loadCouponSheet(cart.catalog);
  const {unitPrices, ...price} = priceCoupon(csv, cart.items, String(account.price_column ?? account.price_tier), campaign.benefit_value);
  const basket = cart.items.map(({sku,quantity}) => [sku,quantity] as const).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  const quoteProof = createHmac('sha256', env.JWT_SECRET).update(JSON.stringify([
    'catalog-coupon-quote-v1', account.id, campaign.id, campaign.revision, cart.catalog, basket, price.subtotalCents, price.discountCents,
  ])).digest('base64url');
  return { campaign, unitPrices, receipt: { code: campaign.code, name: campaign.name, ...price, quoteProof } };
}

async function recordUse(auth: Auth, input: Use) {
  const { account, client } = auth;
  const { campaign, receipt, unitPrices } = await preview(auth, input);
  if (receipt.discountCents !== input.expectedDiscountCents || receipt.totalCents !== input.expectedTotalCents) {
    throw new HttpError(409, 'Os preços ou o cupom mudaram. Confira o novo total.');
  }
  const { data: quote, error } = await client.from('orcamentos').select('numero,total,items').eq('id', input.quoteId).maybeSingle();
  if (error) throw new HttpError(503, 'Não foi possível conferir o orçamento salvo.');
  const lines = storedItems.safeParse(quote?.items);
  const quantities = new Map(input.items.map(item => [item.sku, item.quantity]));
  if (!quote || quote.numero !== input.quoteNumber || Math.round(Number(quote.total) * 100) !== receipt.totalCents ||
      !lines.success || lines.data[0]?.couponCode !== campaign.code || lines.data[0]?.couponProof !== receipt.quoteProof ||
      lines.data.length !== quantities.size || new Set(lines.data.map(line => line.product.sku)).size !== quantities.size ||
      !lines.data.every(({product, quantity}) => {
        const price = unitPrices.get(product.sku);
        return quantities.get(product.sku) === quantity && price?.promotional === Boolean(product.promocao) &&
          price.cents === Math.round((product.promocao || product.valor) * 100);
      })) {
    throw new HttpError(409, 'O orçamento salvo não corresponde ao cupom. Gere o orçamento novamente.');
  }
  const quoteLines = describeQuoteLines(lines.data);
  const confirmed = account.contact_confirmed_at && account.crm_customer_id && account.customer_code;
  // O bloqueio sincroniza o registro com uma edição/pausa da campanha durante a leitura da planilha.
  const { rows: [use] } = await pool.query<{id: string}>(`
    WITH active_campaign AS (
      SELECT c.id FROM catalog_campaigns c JOIN catalog_coupon_selections s ON c.id=s.campaign_id
      WHERE c.id=$1 AND c.revision=$2 AND s.account_id=$3 AND ${usableCampaignSql} FOR SHARE OF c,s
    )
    INSERT INTO catalog_coupon_uses AS u
      (campaign_id, account_id, full_name, email, phone, customer_code, crm_customer_id,
       quote_id, quote_number, subtotal_cents, discount_cents, total_cents, quote_lines, share_requested_at)
    SELECT id,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,CASE WHEN $15::boolean THEN statement_timestamp() END FROM active_campaign
    ON CONFLICT (quote_id) DO UPDATE SET quote_lines=COALESCE(u.quote_lines, EXCLUDED.quote_lines),
      share_requested_at=COALESCE(u.share_requested_at, EXCLUDED.share_requested_at)
    WHERE u.account_id=EXCLUDED.account_id AND u.campaign_id=EXCLUDED.campaign_id
      AND u.subtotal_cents=EXCLUDED.subtotal_cents AND u.discount_cents=EXCLUDED.discount_cents
    RETURNING id`, [
    campaign.id,campaign.revision,account.id,account.full_name,account.email,account.phone,
    confirmed ? account.customer_code : null,confirmed ? account.crm_customer_id : null,
    input.quoteId,input.quoteNumber,receipt.subtotalCents,receipt.discountCents,receipt.totalCents, JSON.stringify(quoteLines), input.shareRequested,
  ]);
  if (!use) throw new HttpError(409, 'O cupom mudou ou o orçamento já foi registrado. Confira novamente.');
  return { ...receipt, useId: use.id };
}

function handle(action: (auth: Auth, body: unknown) => Promise<unknown>): RequestHandler {
  return async (req, res, next) => {
    try {
      const token = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')?.[1] ?? '';
      const auth = await authenticatedCatalogAccount(token);
      res.json(await action(auth, req.body));
    } catch (error) { next(error); }
  };
}
export const catalogCouponRoutes = Router();
catalogCouponRoutes.get('/available', handle(available));
catalogCouponRoutes.post('/select', handle((auth, body) => selectCatalogCoupon(auth.account, selectionBody.parse(body).code)));
catalogCouponRoutes.post('/clear', handle((auth, body) => clearCatalogCoupon(auth.account.id, selectionBody.parse(body).code)));
catalogCouponRoutes.post('/preview', handle(async (auth, body) => (await preview(auth, couponCart.parse(body))).receipt));
catalogCouponRoutes.post('/use', handle((auth, body) => recordUse(auth, couponUse.parse(body))));
