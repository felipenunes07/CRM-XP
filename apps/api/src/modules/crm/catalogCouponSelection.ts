import { catalogCampaignTables, type CatalogCampaignTable } from '@olist-crm/shared';
import { pool } from '../../db/client.js';
import { HttpError } from '../../lib/httpError.js';

// "c" é sempre a campanha nas consultas. A vigência usa o relógio do banco.
export const usableCampaignSql = `c.status='active' AND c.benefit_type='table'
  AND c.benefit_value IN (${catalogCampaignTables.map(column => `'${column}'`).join(',')})
  AND c.starts_at <= statement_timestamp() AND c.ends_at > statement_timestamp()`;
const exposed = 'c.code,c.name,c.benefit_value AS "column",c.ends_at AS "endsAt"';
type SelectedCoupon = { code: string; name: string; column: CatalogCampaignTable; endsAt: Date };
interface Account { id: string; full_name: string; email: string | null; phone: string | null }

export async function activeCatalogCoupon(accountId: string) {
  const { rows } = await pool.query<SelectedCoupon>(`SELECT ${exposed}
    FROM catalog_coupon_selections s JOIN catalog_campaigns c ON c.id=s.campaign_id
    WHERE s.account_id=$1 AND ${usableCampaignSql}`, [accountId]);
  return rows[0] ?? null;
}

export async function selectCatalogCoupon(account: Account, code: string) {
  const {rows} = await pool.query<SelectedCoupon>(`
    WITH eligible AS (
      SELECT c.id,${exposed} FROM catalog_campaigns c WHERE c.code=$2 AND ${usableCampaignSql} FOR SHARE
    ), selection AS (
      INSERT INTO catalog_coupon_selections(account_id,campaign_id) SELECT $1,id FROM eligible
      ON CONFLICT (account_id) DO UPDATE SET campaign_id=EXCLUDED.campaign_id RETURNING campaign_id
    ), claim AS (
      INSERT INTO catalog_coupon_claims(campaign_id,account_id,full_name,email,phone)
      SELECT campaign_id,$1,$3,$4,$5 FROM selection ON CONFLICT (campaign_id,account_id) DO NOTHING
    )
    SELECT code,name,"column","endsAt" FROM eligible JOIN selection ON selection.campaign_id=eligible.id`,
    [account.id, code, account.full_name, account.email, account.phone]);
  if (!rows[0]) throw new HttpError(422, 'Cupom indisponível ou fora da validade.');
  return { coupon: rows[0], serverNow: new Date().toISOString() };
}

export async function clearCatalogCoupon(accountId: string, code: string) {
  const { rowCount } = await pool.query(`DELETE FROM catalog_coupon_selections s USING catalog_campaigns c
    WHERE s.account_id=$1 AND s.campaign_id=c.id AND c.code=$2`, [accountId,code]);
  if (!rowCount && await activeCatalogCoupon(accountId))
    throw new HttpError(409, 'O cupom da sua conta mudou. Atualize para conferir.');
  return { coupon: null, serverNow: new Date().toISOString() };
}
