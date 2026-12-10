import { Router } from 'express';
import { z } from 'zod';
import type { SeparationCard, SeparationStage } from '@olist-crm/shared';
import { pool } from '../../db/client.js';
import { HttpError } from '../../lib/httpError.js';
import { requirePermission } from '../platform/authMiddleware.js';

export const catalogSeparationRoutes = Router();
const stage = z.enum(['new','picking','done']);
catalogSeparationRoutes.get('/', async (req, res, next) => {
  try {
    const { search, urgent, limit } = z.object({ search: z.string().trim().max(120).default(''),
      urgent: z.enum(['true','false']).default('false'), limit: z.coerce.number().int().min(1).max(2147483647).default(24) }).parse(req.query);
    const { rows } = await pool.query<SeparationCard & { count: number }>(`
      SELECT id, quote_number AS number, customer, received_at AS "receivedAt", requested_date AS "requestedDate",
        items, total, stage, revision, count FROM (
          SELECT s.*, (count(*) OVER (PARTITION BY stage))::int AS count,
            row_number() OVER (PARTITION BY stage ORDER BY (requested_date IS NOT NULL AND stage <> 'done') DESC,
              CASE WHEN stage='done' THEN updated_at END DESC, received_at, id) AS position
          FROM catalog_separation s WHERE (NOT $1::boolean OR requested_date IS NOT NULL)
            AND ($2='' OR strpos(lower(customer),lower($2))>0 OR strpos('#'||quote_number,$2)>0
                 OR EXISTS (SELECT FROM jsonb_array_elements(items) line WHERE strpos(lower(line->>'name'),lower($2))>0))
        ) ranked WHERE position <= $3 ORDER BY stage, position`, [urgent === 'true', search, limit]);
    const counts: Record<SeparationStage, number> = { new: 0, picking: 0, done: 0 };
    const cards = rows.map(({ count, ...card }) => { counts[card.stage] = count; return card; });
    res.json({ cards, counts });
  } catch (error) { next(error); }
});
catalogSeparationRoutes.patch('/:id', requirePermission('catalog.separation.manage'), async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const input = z.object({ stage, revision: z.number().int().nonnegative() }).strict().parse(req.body);
    const moved = await pool.query(`UPDATE catalog_separation SET stage=$2, revision=revision+1, updated_at=now(), updated_by=$4
      WHERE id=$1 AND revision=$3 AND stage<>$2 RETURNING id`, [id, input.stage, input.revision, req.user!.id]);
    if (!moved.rowCount) throw new HttpError(409, 'Este pedido foi atualizado. Confira a etapa atual antes de mover.');
    res.sendStatus(204);
  } catch (error) { next(error); }
});
