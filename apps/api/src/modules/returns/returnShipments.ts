import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  returnDeadline,
  type DeclaredPart,
  type ReturnPurchase,
} from '@olist-crm/shared';
import { pool } from '../../db/client.js';
import { HttpError } from '../../lib/httpError.js';
import { requirePermission } from '../platform/authMiddleware.js';
import {
  command,
  lockCase,
  record,
  transaction,
} from './returnTransactions.js';
import { applyItemChanges, getReturnDetail } from './returnService.js';

import { deadlineRules, rulesColumns } from './returnDeadlines.js';

const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
const uuid = z.string().uuid();
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const localDay = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(),
  );
const date = z.string().date();
const purchaseSchema = z.object({
  order: z.string().trim().min(1).max(160),
  sku: z.string().trim().min(1).max(100),
  date,
  model: z.string().max(500),
});
const line = z.object({
  model: z.string().trim().min(1).max(500),
  quantity: z.number().int().min(1).max(100000),
  defect: z.string().trim().min(1).max(2000),
  lot: z.string().trim().max(150),
  purchase: purchaseSchema.nullable(),
});
const rulesSchema = z.object({
  triageDays: z.number().int().min(0).max(365),
  vvDays: z.number().int().min(0).max(365),
  warrantyDays: z.number().int().min(0).max(3650).nullable(),
  weekdays: z.boolean(),
  version: z.number().int().positive(),
});
const shipmentSelect = `SELECT s.id,s.customer_id AS "customerId",c.display_name AS customer,c.customer_code AS code,s.sent_on::text AS "sentOn",s.lines,s.checked,s.case_id AS "caseId",s.warranty_days AS "warrantyDays",s.weekdays FROM return_customer_shipments s JOIN customers c ON c.id=s.customer_id`;
async function invitation(
  token: string,
  db: Pick<typeof pool, 'query'>,
  lock = false,
) {
  const row = (
    await db.query(
      'SELECT id,customer_id,submitted_at,submission_hash FROM return_customer_shipments WHERE token_hash=$1 AND expires_at>now()' +
        (lock ? ' FOR UPDATE' : ''),
      [digest(tokenSchema.parse(token))],
    )
  ).rows[0];
  if (!row)
    throw new HttpError(
      404,
      'Link inválido ou vencido. Peça um novo link à vendedora.',
    );
  return row;
}
// Only the linked customer, never prices or the CRM customer directory.
async function purchases(
  db: Pick<typeof pool, 'query'>,
  customerId: string,
  term: string,
  exact?: ReturnPurchase,
): Promise<ReturnPurchase[]> {
  const result = await db.query(
    `WITH customer AS (SELECT customer_code FROM customers WHERE id=$1),
    sales AS MATERIALIZED (SELECT s.order_number,s.source_system,s.sku,s.item_description,s.sale_date,s.quantity,s.unit_price FROM resolved_sales_raw s JOIN customer c ON c.customer_code=s.customer_code
      WHERE source_customer_code IN (SELECT customer_code FROM customer UNION SELECT source_customer_code FROM customer_identity_corrections WHERE canonical_customer_code IN(SELECT customer_code FROM customer))
      AND lower(coalesce(order_status,''))<>'cancelado'),
    preferred AS (SELECT DISTINCT ON(order_number) order_number,source_system FROM sales ORDER BY order_number,CASE WHEN source_system='supabase_2026' THEN 0 ELSE 1 END,source_system)
    SELECT DISTINCT s.order_number AS "order",trim(s.sku) AS sku,coalesce(s.item_description,'') AS model,s.sale_date::date::text AS date
    FROM sales s JOIN preferred USING(order_number,source_system) WHERE quantity>0 AND unit_price>0 AND trim(sku)<>'' AND sale_date IS NOT NULL
      AND (($3::text IS NULL AND concat_ws(' ',item_description,sku,order_number) ILIKE $2) OR (s.order_number=$3 AND trim(sku)=$4 AND s.sale_date::date=$5::date))
    ORDER BY date DESC,"order",sku LIMIT 25`,
    [
      customerId,
      '%' + term + '%',
      exact?.order ?? null,
      exact?.sku ?? null,
      exact?.date ?? null,
    ],
  );
  return result.rows;
}
export const publicShipmentRoutes = Router();
publicShipmentRoutes.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
publicShipmentRoutes.post('/open', async (req, res) => {
  const inv = await invitation(req.body.token, pool);
  res.json({
    submitted: Boolean(inv.submitted_at),
    rules: await deadlineRules(),
  });
});
publicShipmentRoutes.post('/purchases', async (req, res) => {
  const input = z
    .object({ token: tokenSchema, search: z.string().trim().min(2).max(100) })
    .parse(req.body);
  const inv = await invitation(input.token, pool);
  if (inv.submitted_at)
    throw new HttpError(409, 'Esta declaração já foi enviada.');
  res.json(await purchases(pool, inv.customer_id, input.search));
});
publicShipmentRoutes.post('/submit', async (req, res) => {
  const i = z
    .object({
      token: tokenSchema,
      sentOn: date,
      lines: z.array(line).min(1).max(100),
    })
    .parse(req.body);
  if (
    i.sentOn > localDay() ||
    i.lines.reduce((sum, l) => sum + l.quantity, 0) > 100000
  )
    throw new HttpError(
      400,
      'Confira a data do envio e a quantidade de peças.',
    );
  const hash = digest(JSON.stringify([i.sentOn, i.lines]));
  await transaction(async (db) => {
    const inv = await invitation(i.token, db, true);
    if (inv.submitted_at) {
      if (inv.submission_hash === hash) return;
      throw new HttpError(409, 'Esta declaração já foi enviada.');
    }
    const rules = await deadlineRules(db);
    for (const part of i.lines) {
      if (!part.purchase) continue;
      const match = (
        await purchases(db, inv.customer_id, '', part.purchase)
      ).find((p) => p.model === part.purchase?.model);
      if (!match || match.date > i.sentOn)
        throw new HttpError(
          400,
          'Confira a compra de origem e a data do envio.',
        );
      if (
        rules.warrantyDays !== null &&
        i.sentOn >
          returnDeadline(match.date, rules.warrantyDays, rules.weekdays)
      )
        throw new HttpError(
          400,
          'A data do envio ultrapassa a garantia desta compra. Solicite revisão à equipe.',
        );
      part.purchase = match;
    }
    await db.query(
      'UPDATE return_customer_shipments SET sent_on=$2,lines=$3,submission_hash=$4,submitted_at=now(),warranty_days=$5,weekdays=$6 WHERE id=$1',
      [
        inv.id,
        i.sentOn,
        JSON.stringify(i.lines),
        hash,
        rules.warrantyDays,
        rules.weekdays,
      ],
    );
  });
  res.json({ submitted: true });
});

export const shipmentRoutes = Router();
shipmentRoutes.get('/rules', async (_req, res) => {
  res.json(await deadlineRules());
});
shipmentRoutes.put(
  '/rules',
  requirePermission('returns.configure'),
  async (req, res) => {
    const r = rulesSchema.parse(req.body);
    const result = await pool.query(
      'UPDATE return_deadline_rules SET triage_days=$1,vv_days=$2,warranty_days=$3,weekdays=$4,version=version+1 WHERE singleton AND version=$5 RETURNING ' +
        rulesColumns,
      [r.triageDays, r.vvDays, r.warrantyDays, r.weekdays, r.version],
    );
    if (!result.rowCount)
      throw new HttpError(409, 'Os prazos mudaram. Atualize antes de salvar.');
    res.json(result.rows[0]);
  },
);
export const invitationRoutes = Router();
invitationRoutes.use(requirePermission('returns.invite'));
invitationRoutes.get('/customers', async (req, res) => {
  const term = z.string().trim().min(2).max(150).parse(req.query.search);
  res.json(
    (
      await pool.query(
        'SELECT id, customer_code AS code,display_name AS name FROM customers WHERE display_name ILIKE $1 OR customer_code ILIKE $1 ORDER BY customer_code,id LIMIT 30',
        ['%' + term + '%'],
      )
    ).rows,
  );
});
invitationRoutes.post('/', async (req, res) => {
  const id = uuid.parse(req.body.customerId),
    token = randomBytes(32).toString('hex');
  const result = await pool.query(
    'INSERT INTO return_customer_shipments(customer_id,token_hash,issued_by) SELECT id,$2,$3 FROM customers WHERE id=$1 RETURNING id',
    [id, digest(token), req.user!.id],
  );
  if (!result.rowCount) throw new HttpError(404, 'Cliente não encontrado.');
  res.json({ token });
});
shipmentRoutes.get('/', async (req, res) => {
  const search = z
    .string()
    .trim()
    .max(150)
    .parse(req.query.search ?? '');
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .parse(req.query.page ?? 1);
  res.json(
    (
      await pool.query(
        shipmentSelect +
          ` WHERE submitted_at IS NOT NULL AND concat_ws(' ',c.display_name,c.customer_code) ILIKE $1 ORDER BY (case_id IS NULL) DESC,submitted_at DESC,s.id LIMIT 26 OFFSET $2`,
        ['%' + search + '%', (page - 1) * 25],
      )
    ).rows,
  );
});
shipmentRoutes.get('/case/:id', async (req, res) => {
  res.json(
    (
      await pool.query(shipmentSelect + ' WHERE case_id=$1', [
        uuid.parse(req.params.id),
      ])
    ).rows[0] ?? null,
  );
});
shipmentRoutes.get('/case/:id/purchases', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT customer_id FROM return_cases WHERE id=$1',
    [uuid.parse(req.params.id)],
  );
  if (!rows[0]) throw new HttpError(404, 'Protocolo não encontrado.');
  res.json(
    await purchases(
      pool,
      rows[0].customer_id,
      z.string().trim().min(2).max(100).parse(req.query.search),
    ),
  );
});
shipmentRoutes.post(
  '/case/:id/check',
  requirePermission('returns.manage'),
  async (req, res) => {
    const id = uuid.parse(req.params.id),
      actor = req.user!;
    const input = z
      .object({
        requestId: uuid,
        version: z.number().int().positive(),
        parts: z
          .array(
            z.object({
              model: z.string().trim().min(1).max(500),
              quantity: z.number().int().min(0).max(100000),
              note: z.string().trim().max(2000),
              lot: z.string().trim().max(150).default(''),
              vv: z.boolean(),
              purchase: purchaseSchema.nullable().optional(),
            }),
          )
          .min(1)
          .max(100),
      })
      .parse(req.body);
    await command(
      'shipment_check',
      { caseId: id, ...input },
      actor,
      async (db) => {
        const parent = await lockCase(db, id, input.version);
        if (
          !actor.permissions?.includes('returns.logistics') &&
          parent.assignee_id !== actor.id
        )
          throw new HttpError(
            403,
            'A conferência pertence ao técnico atribuído.',
          );
        const s = (
          await db.query(
            'SELECT *,sent_on::text AS day FROM return_customer_shipments WHERE case_id=$1 FOR UPDATE',
            [id],
          )
        ).rows[0];
        if (!s || s.checked || parent.stage !== 'triage')
          throw new HttpError(
            409,
            'Confira a remessa durante a triagem, uma única vez.',
          );
        const original = s.lines as DeclaredPart[];
        if (original.length !== input.parts.length)
          throw new HttpError(400, 'Confira todas as linhas declaradas.');
        for (const part of input.parts) {
          if (
            part.purchase &&
            (part.purchase.date > s.day ||
              !(
                await purchases(db, parent.customer_id, '', part.purchase)
              ).some((p) => p.model === part.purchase!.model))
          )
            throw new HttpError(400, 'Compra de origem inválida.');
        }
        const changes = input.parts.flatMap((p, n) => {
          const declared = original[n]!;
          if (
            (declared.quantity !== p.quantity || declared.model !== p.model) &&
            !p.note
          )
            throw new HttpError(
              400,
              'Informe o motivo da divergência na linha ' + (n + 1),
            );
          if (!p.quantity) return [];
          return [
            {
              kind: 'add' as const,
              id: randomUUID(),
              fields: {
                model: p.model,
                quantity: p.quantity,
                sku: p.purchase?.sku ?? '',
                frame: '',
                color: '',
                manufacturer: p.vv ? 'VV' : '',
                outcome: 'pending' as const,
                reason: '',
                testNotes: '',
                customerReportedDefect: declared.defect,
              },
            },
          ];
        });
        await applyItemChanges(db, id, parent, changes, input.version, actor);
        await db.query(
          'UPDATE return_customer_shipments SET checked=$2 WHERE id=$1',
          [s.id, JSON.stringify(input.parts)],
        );
        await record(
          db,
          id,
          'shipment_checked',
          { shipmentId: s.id, parts: input.parts },
          actor,
        );
        return id;
      },
    );
    res.json(await getReturnDetail(id));
  },
);
