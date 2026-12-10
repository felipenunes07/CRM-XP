import { pool } from '../../db/client.js';
import { env } from '../../lib/env.js';
import { logger } from '../../lib/logger.js';
import { startRecurringJob } from '../platform/scheduledJobs.js';
import { sendToGroup } from './offboardingAlertService.js';
import { catalogClient } from './catalogCustomerService.js';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const today = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
const trophyGroup = 'INT 🏆强大团队🏆 XP BRASIL';

async function urgentGroup() {
  const configured = env.WHATSAPP_ATTENDANCE_REPORT_GROUP_JID.trim();
  if (configured && /^\d+(?:-\d+)?@g\.us$/.test(configured)) return configured;
  const { rows } = await pool.query<{jid: string}>(
    'SELECT jid FROM whatsapp_groups WHERE lower(trim(source_name))=lower($1) LIMIT 2', [trophyGroup]);
  if (rows.length !== 1 || !/^\d+(?:-\d+)?@g\.us$/.test(rows[0]!.jid))
    throw new Error('Configure o grupo INT Troféu para receber solicitações urgentes.');
  return rows[0]!.jid;
}

export async function dispatchUrgentShipping() {
  // A leitura do catálogo pode ser repetida. A chamada ao WhatsApp só é iniciada uma vez.
  const { rows } = await pool.query<{quote_id: string; quote_number: string}>(
    `UPDATE catalog_urgent_shipping SET retry_after=now()+interval '1 minute'
     WHERE quote_id IN (SELECT quote_id FROM catalog_urgent_shipping
       WHERE status='pending' AND requested_for=${today} AND retry_after<=now()
       ORDER BY retry_after,received_at LIMIT 10 FOR UPDATE SKIP LOCKED)
     RETURNING quote_id,quote_number`);
  if (!rows.length) return;
  const destination = await urgentGroup();
  for (const row of rows) {
    try {
      const { data, error } = await catalogClient().from('orcamentos').select('numero,total,items')
        .eq('id', row.quote_id).maybeSingle();
      if (error) throw new Error('Não foi possível consultar o orçamento no catálogo.');
      if (!data || String(data.numero) !== String(row.quote_number) || !Array.isArray(data.items)) {
        await pool.query("UPDATE catalog_urgent_shipping SET status='invalid' WHERE quote_id=$1 AND status='pending'", [row.quote_id]);
        continue;
      }
      const quantity = data.items.reduce((sum, item) => sum + Number(item?.quantity ?? 0), 0);
      const message = `⚡ Separação urgente · Orçamento #${data.numero}\nO cliente solicitou envio hoje. Confirmem a disponibilidade de despacho.\n${quantity} peça(s) · ${money.format(Number(data.total))}`;
      const claim = await pool.query(`UPDATE catalog_urgent_shipping SET status='sending',group_jid=$2
        WHERE quote_id=$1 AND status='pending' AND requested_for=${today} RETURNING quote_id`, [row.quote_id,destination]);
      if (!claim.rowCount) continue;
      try {
        await sendToGroup(destination, message, env.WHATSAPP_ATTENDANCE_REPORT_INSTANCE_ID);
      } catch (error) {
        // Se o provedor recebeu a mensagem antes de falhar, repetir duplicaria o alerta.
        await pool.query("UPDATE catalog_urgent_shipping SET status='review' WHERE quote_id=$1", [row.quote_id]);
        throw error;
      }
      await pool.query("UPDATE catalog_urgent_shipping SET status='sent',sent_at=now() WHERE quote_id=$1", [row.quote_id]);
    } catch (error) {
      logger.error('catalog urgent shipping alert failed', { quoteId: row.quote_id, error: String(error) });
    }
  }
}

export function startUrgentShippingAlerts() {
  return startRecurringJob({ intervalMs: 15_000, run: dispatchUrgentShipping,
    onError: error => logger.error('catalog urgent shipping dispatch failed', {error: String(error)}) });
}
