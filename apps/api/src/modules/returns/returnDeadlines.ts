import type { ReturnDeadlineRules } from '@olist-crm/shared';
import { pool } from '../../db/client.js';

export const rulesColumns =
  'triage_days AS "triageDays", vv_days AS "vvDays", warranty_days AS "warrantyDays", weekdays, version';
export async function deadlineRules(
  db: Pick<typeof pool, 'query'> = pool,
): Promise<ReturnDeadlineRules> {
  return (
    await db.query(
      'SELECT ' + rulesColumns + ' FROM return_deadline_rules WHERE singleton',
    )
  ).rows[0];
}
