import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import type {JwtUser} from '../platform/authService.js';
import {HttpError} from '../../lib/httpError.js';
import {command,lockCase,record,transaction} from './returnTransactions.js';
import {planReturnLegacyMigration,RETURN_LEGACY_MIGRATION_RULE,type MigrationSourceRow,type MigrationPayment,type MigrationCase,type MigrationDecision} from './returnLegacyMigrationPlan.js';

const ensure=(value:unknown,message:string)=>{if(!value)throw new HttpError(409,message);};
export const acceptedMigrationStatuses="('template','historical','financial_linked','protocol_linked')";
export const migrationJoin='LEFT JOIN return_legacy_migration_reviews a ON a.fingerprint=r.fingerprint AND a.occurrence=r.occurrence AND a.active';
export const migrationUnresolved=`l.id IS NULL AND e.id IS NULL AND (a.id IS NULL OR a.status NOT IN ${acceptedMigrationStatuses})`;

async function migrationInputs(client:PoolClient,lock=false){
 const revision=(await client.query('SELECT id,source_revision,row_count FROM return_legacy_revisions WHERE active')).rows[0];ensure(revision,'Atualize a origem antes de conciliar');
 const financial=(await client.query('SELECT id,source_file_updated_at FROM customer_credit_snapshots WHERE is_active ORDER BY id'+(lock?' FOR SHARE':''))).rows;
 const rows=(await client.query(`SELECT r.id,r.fingerprint,r.occurrence,r.document,r.customer_code,r.customer_name,r.occurred_on,r.sku,r.description,r.signed_quantity::text,r.amount_cents::text,r.raw_payload FROM return_legacy_rows r WHERE revision_id=$1 ORDER BY row_number`,[revision.id])).rows as MigrationSourceRow[];
 const payments=(await client.query(`SELECT p.id,p.snapshot_id,p.customer_id,p.customer_code,p.payment_key,p.payment_number,p.payment_date::text,p.amount::text,p.payment_type FROM customer_credit_payment_entries p JOIN customer_credit_snapshots s ON s.id=p.snapshot_id AND s.is_active WHERE p.payment_type ILIKE ANY(ARRAY['%troc%','%def%','%cancel%'])`)).rows as MigrationPayment[];
 const numbers=[...new Set(rows.flatMap(r=>Object.values(r.raw_payload).flatMap(v=>typeof v==='string'?(v.match(/\bTR-\d{6,}\b/gi)??[]).map(p=>p.slice(3)):[])))].filter(n=>BigInt(n)<=9223372036854775807n);
 const cases=numbers.length?(await client.query(`SELECT r.id,'TR-'||lpad(r.protocol_number::text,GREATEST(6,length(r.protocol_number::text)),'0') AS protocol,c.customer_code,r.version,r.received_quantity,COALESCE((SELECT jsonb_agg(jsonb_build_object('sku',i.sku,'quantity',i.quantity)) FROM return_items i WHERE i.case_id=r.id),'[]') AS items FROM return_cases r JOIN customers c ON c.id=r.customer_id WHERE r.protocol_number=ANY($1::bigint[]) ORDER BY r.id`,[numbers])).rows as MigrationCase[]:[];
 const financeThrough=financial.map(s=>new Date(s.source_file_updated_at).toISOString().slice(0,10)).sort().at(-1)??null;
 const plan=planReturnLegacyMigration(rows,payments,cases,financeThrough);
 const staleLinks=new Set((await client.query(`SELECT DISTINCT l.case_id FROM return_legacy_links l WHERE l.active AND NOT EXISTS(SELECT 1 FROM return_legacy_rows r WHERE r.revision_id=$1 AND r.fingerprint=l.fingerprint AND r.occurrence=l.occurrence)`,[revision.id])).rows.map(r=>r.case_id));
 const activeLinks=new Map((await client.query('SELECT fingerprint,occurrence,case_id FROM return_legacy_links WHERE active')).rows.map(r=>[r.fingerprint+':'+r.occurrence,r.case_id]));
 for(const decision of plan)if(decision.caseId&&(staleLinks.has(decision.caseId)||(activeLinks.has(decision.fingerprint+':'+decision.occurrence)&&activeLinks.get(decision.fingerprint+':'+decision.occurrence)!==decision.caseId))){decision.status='needs_review';decision.caseId=null;decision.reasonCode='protocol_source_changed';decision.reason='Existe vínculo anterior divergente ou alterado na origem. Conferir o vínculo antes de associar novas linhas.';decision.hash=createHash('sha256').update(decision.hash+'|protocol_source_changed').digest('hex');}
 const summary:Record<string,unknown>={rows:rows.length,template:0,historical:0,financial_linked:0,protocol_linked:0,needs_review:0,waiting_finance:0,reviewGroups:0,waitingGroups:0,linkedFinancialDocuments:0,linkedFinancialCents:'0',nativePiecesCreated:0,nativeCreditsCreated:0,stockCreated:0};
 const reviewGroups=new Set<string>(),waitingGroups=new Set<string>(),matchedPayments=new Map<string,string>();
 for(const d of plan){summary[d.status]=Number(summary[d.status])+1;if(d.status==='needs_review')reviewGroups.add(d.groupKey);if(d.status==='waiting_finance')waitingGroups.add(d.groupKey);const p=d.evidence.payment as {paymentKey:string;customerCode:string;amount:string}|undefined;if(p)matchedPayments.set(JSON.stringify([p.customerCode,p.paymentKey]),p.amount);}
 summary.reviewGroups=reviewGroups.size;summary.waitingGroups=waitingGroups.size;summary.linkedFinancialDocuments=matchedPayments.size;
 summary.linkedFinancialCents=String([...matchedPayments.values()].reduce((sum,value)=>{const [n,decimal='']=value.split('.');return sum+BigInt(n!)*100n+BigInt(decimal.padEnd(2,'0'));},0n));
 const hash=createHash('sha256').update(plan.map(d=>d.hash).sort().join('\n')).digest('hex');
 return {revision,financial,plan,cases,summary,hash};
}

export async function previewReturnLegacyMigration(){return transaction(async client=>{await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');const {revision,financial,summary,hash}=await migrationInputs(client);return {revision:revision.source_revision,financialSnapshots:financial.map(s=>s.id),summary,hash};});}

async function applyMigration(client:PoolClient,expectedRevision:string|null,actor:JwtUser|null){
 await client.query("SELECT pg_advisory_xact_lock(hashtextextended('return-legacy-sync',0))");
 await client.query("SELECT pg_advisory_xact_lock(hashtextextended('return-legacy-review',0))");
 const data=await migrationInputs(client,true);if(expectedRevision)ensure(data.revision.source_revision===expectedRevision,'A origem mudou. Atualize a conferência antes de conciliar.');
 const financialSnapshots=data.financial.map(s=>s.id),previous=(await client.query('SELECT * FROM return_legacy_migration_runs ORDER BY created_at DESC LIMIT 1')).rows[0];
 if(previous?.plan_hash===data.hash&&previous.revision_id===data.revision.id&&JSON.stringify(previous.financial_snapshots)===JSON.stringify(financialSnapshots)){await client.query('UPDATE return_legacy_migration_runs SET verified_at=NOW() WHERE id=$1',[previous.id]);return previous.id as string;}
 const runId=randomUUID();
 await client.query(`INSERT INTO return_legacy_migration_runs(id,revision_id,financial_snapshots,rule_version,plan_hash,summary,author_id,author_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[runId,data.revision.id,JSON.stringify(financialSnapshots),RETURN_LEGACY_MIGRATION_RULE,data.hash,JSON.stringify(data.summary),actor?.id??null,actor?.name??'Conciliação automática do CRM']);
 const current=(await client.query('SELECT id,fingerprint,occurrence,decision_hash FROM return_legacy_migration_reviews WHERE active')).rows;
 const byKey=new Map(current.map(r=>[r.fingerprint+':'+r.occurrence,r]));
 const changed=data.plan.filter(d=>byKey.get(d.fingerprint+':'+d.occurrence)?.decision_hash!==d.hash);
 for(let offset=0;offset<changed.length;offset+=500){
  const part=changed.slice(offset,offset+500);
  await client.query(`UPDATE return_legacy_migration_reviews a SET active=FALSE,superseded_at=NOW() FROM jsonb_to_recordset($1::jsonb) AS x(fingerprint text,occurrence int) WHERE a.active AND a.fingerprint=x.fingerprint AND a.occurrence=x.occurrence`,[JSON.stringify(part)]);
  await client.query(`INSERT INTO return_legacy_migration_reviews(run_id,source_row_id,fingerprint,occurrence,group_key,status,reason_code,reason,case_id,evidence,decision_hash) SELECT $1,x."rowId",x.fingerprint,x.occurrence,x."groupKey",x.status,x."reasonCode",x.reason,x."caseId",x.evidence,x.hash FROM jsonb_to_recordset($2::jsonb) AS x("rowId" uuid,fingerprint text,occurrence int,"groupKey" text,status text,"reasonCode" text,reason text,"caseId" uuid,evidence jsonb,hash text)`,[runId,JSON.stringify(part)]);
 }
 const nativeGroups=new Map<string,MigrationDecision[]>();for(const d of data.plan)if(d.caseId){nativeGroups.set(d.caseId,[...(nativeGroups.get(d.caseId)??[]),d]);}
 for(const [id,decisions] of nativeGroups){
  const target=data.cases.find(c=>c.id===id)!;await lockCase(client,id,target.version);
  let inserted=0;
  for(const d of decisions){
   const old=(await client.query('SELECT case_id FROM return_legacy_links WHERE active AND fingerprint=$1 AND occurrence=$2',[d.fingerprint,d.occurrence])).rows[0];
   ensure(!old||old.case_id===id,'Uma linha já está vinculada a outro protocolo; confira o vínculo existente.');
   if(old||(await client.query('SELECT 1 FROM return_legacy_exclusions WHERE fingerprint=$1 AND occurrence=$2',[d.fingerprint,d.occurrence])).rowCount)continue;
   await client.query(`INSERT INTO return_legacy_links(source_row_id,fingerprint,occurrence,case_id,source_revision,review_reason,author_id,author_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[d.rowId,d.fingerprint,d.occurrence,id,data.revision.source_revision,d.reason,actor?.id??null,actor?.name??'Conciliação automática do CRM']);inserted++;
  }
  if(inserted){if(actor)await record(client,id,'legacy_auto_linked',{runId,rows:inserted},actor);else await client.query('UPDATE return_cases SET version=version+1,updated_at=NOW() WHERE id=$1',[id]);}
 }
 await client.query(`UPDATE return_legacy_migration_runs SET summary=summary||$2::jsonb WHERE id=$1`,[runId,JSON.stringify({changedDecisions:changed.length})]);
 return runId;
}

export async function automaticallyReconcileReturnLegacy(){return transaction(client=>applyMigration(client,null,null));}
export async function reconcileReturnLegacy(payload:unknown,actor:JwtUser){
 const i=z.object({requestId:z.string().uuid(),revision:z.string().min(1).max(100)}).strict().parse(payload);
 return command('legacy_auto_reconcile',i,actor,client=>applyMigration(client,i.revision,actor));
}

export async function returnLegacyMigrationSummary(client:PoolClient){
 const latest=(await client.query(`SELECT a.id,a.rule_version AS "ruleVersion",a.summary,a.created_at AS "createdAt",a.verified_at AS "verifiedAt",v.source_revision AS "sourceRevision" FROM return_legacy_migration_runs a JOIN return_legacy_revisions v ON v.id=a.revision_id ORDER BY a.created_at DESC LIMIT 1`)).rows[0]??null;
 if(!latest)return null;
 const counts=(await client.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE l.id IS NOT NULL)::int AS linked,count(*) FILTER(WHERE l.id IS NULL AND e.id IS NOT NULL)::int AS "manuallyReviewed",count(*) FILTER(WHERE l.id IS NULL AND e.id IS NULL AND a.status IN ${acceptedMigrationStatuses})::int AS automatic,count(*) FILTER(WHERE l.id IS NULL AND e.id IS NULL AND a.status='needs_review')::int AS "needsReview",count(*) FILTER(WHERE l.id IS NULL AND e.id IS NULL AND a.id IS NULL)::int AS unclassified,count(*) FILTER(WHERE l.id IS NULL AND e.id IS NULL AND a.status='waiting_finance')::int AS "waitingFinance" FROM return_legacy_rows r JOIN return_legacy_revisions v ON v.id=r.revision_id AND v.active LEFT JOIN return_legacy_links l ON l.fingerprint=r.fingerprint AND l.occurrence=r.occurrence AND l.active LEFT JOIN return_legacy_exclusions e ON e.fingerprint=r.fingerprint AND e.occurrence=r.occurrence ${migrationJoin}`)).rows[0];
 return {...latest,counts};
}

const queueFrom=`FROM return_legacy_rows r JOIN return_legacy_revisions v ON v.id=r.revision_id AND v.active JOIN return_legacy_migration_reviews a ON a.fingerprint=r.fingerprint AND a.occurrence=r.occurrence AND a.active LEFT JOIN return_legacy_links l ON l.fingerprint=r.fingerprint AND l.occurrence=r.occurrence AND l.active LEFT JOIN return_legacy_exclusions e ON e.fingerprint=r.fingerprint AND e.occurrence=r.occurrence WHERE a.status='needs_review' AND l.id IS NULL AND e.id IS NULL`;
const queueHaving='HAVING bool_or(r.customer_code ILIKE $1 OR r.customer_name ILIKE $1 OR r.document ILIKE $1 OR r.sku ILIKE $1)';
export async function returnLegacyMigrationQueue(client:PoolClient,search:string,page:number){
 const total=(await client.query(`SELECT count(*)::int AS n FROM (SELECT a.group_key ${queueFrom} GROUP BY a.group_key ${queueHaving}) groups`,['%'+search+'%'])).rows[0].n;
 const groups=(await client.query(`SELECT a.group_key AS key,min(r.customer_code) AS "customerCode",min(r.customer_name) AS "customerName",min(r.document) AS document,min(r.occurred_on) AS "occurredOn",count(*)::int AS "rowCount",array_agg(DISTINCT a.reason) AS reasons,array_agg(DISTINCT a.reason_code) AS "reasonCodes",md5(string_agg(r.fingerprint||':'||r.occurrence||':'||a.decision_hash,'|' ORDER BY r.fingerprint,r.occurrence)) AS hash ${queueFrom} GROUP BY a.group_key ${queueHaving} ORDER BY min(r.occurred_on),min(r.document) LIMIT 20 OFFSET $2`,['%'+search+'%',(page-1)*20])).rows;
 return {groups,total,page};
}

export async function reviewReturnLegacyMigrationGroup(payload:unknown,actor:JwtUser){
 const i=z.object({requestId:z.string().uuid(),revision:z.string().min(1).max(100),groupKey:z.string().max(1000),hash:z.string().regex(/^[a-f0-9]{32}$/),caseId:z.string().uuid().nullable(),caseVersion:z.number().int().positive().optional(),reason:z.string().trim().min(10).max(3500),evidenceReference:z.string().trim().min(3).max(250)}).strict().parse(payload);
 return command('legacy_migration_group',i,actor,async client=>{
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('return-legacy-sync',0))");await client.query("SELECT pg_advisory_xact_lock(hashtextextended('return-legacy-review',0))");
  const revision=(await client.query('SELECT id,source_revision FROM return_legacy_revisions WHERE active')).rows[0];ensure(revision?.source_revision===i.revision,'A planilha mudou; recarregue o grupo antes da conferência.');
  const rows=(await client.query(`SELECT r.*,a.decision_hash FROM return_legacy_rows r JOIN return_legacy_migration_reviews a ON a.fingerprint=r.fingerprint AND a.occurrence=r.occurrence AND a.active WHERE r.revision_id=$1 AND a.group_key=$2 AND a.status='needs_review' AND NOT EXISTS(SELECT 1 FROM return_legacy_links l WHERE l.fingerprint=r.fingerprint AND l.occurrence=r.occurrence AND l.active) AND NOT EXISTS(SELECT 1 FROM return_legacy_exclusions e WHERE e.fingerprint=r.fingerprint AND e.occurrence=r.occurrence) ORDER BY r.fingerprint,r.occurrence`,[revision.id,i.groupKey])).rows;
  ensure(rows.length,'Este grupo já foi conferido.');
  const hash=createHash('md5').update(rows.map(r=>r.fingerprint+':'+r.occurrence+':'+r.decision_hash).join('|')).digest('hex');ensure(hash===i.hash,'O grupo mudou; confira novamente as linhas.');
  const reason=i.reason+' · Evidência: '+i.evidenceReference;
  if(i.caseId){
   ensure(i.caseVersion,'Informe a versão do atendimento.');const parent=await lockCase(client,i.caseId,i.caseVersion!);const customer=(await client.query('SELECT customer_code FROM customers WHERE id=$1',[parent.customer_id])).rows[0];
   const code=(v:unknown)=>String(v??'').replace(/[^A-Z0-9]/gi,'').toUpperCase();ensure(rows.every(r=>code(r.customer_code)===code(customer.customer_code)),'O protocolo precisa pertencer ao cliente de todas as linhas.');
   for(const r of rows)await client.query(`INSERT INTO return_legacy_links(source_row_id,fingerprint,occurrence,case_id,source_revision,review_reason,author_id,author_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[r.id,r.fingerprint,r.occurrence,i.caseId,i.revision,reason,actor.id,actor.name]);
   await record(client,i.caseId,'legacy_group_linked',{groupKey:i.groupKey,rows:rows.length,reason},actor);
  }else for(const r of rows)await client.query('INSERT INTO return_legacy_exclusions(fingerprint,occurrence,source_row_id,reason,author_id) VALUES($1,$2,$3,$4,$5)',[r.fingerprint,r.occurrence,r.id,reason,actor.id]);
  await client.query(`INSERT INTO return_settings_events(resource,author_id,author_name,data) VALUES('legacy_group_review',$1,$2,$3)`,[actor.id,actor.name,JSON.stringify({...i,rows:rows.map(r=>({id:r.id,fingerprint:r.fingerprint,occurrence:r.occurrence})),reason})]);
  return rows[0]!.id as string;
 });
}
