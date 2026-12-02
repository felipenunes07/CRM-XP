// Rehearses the real source against real services, in the guarded local preview schema only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {migrations} from '../apps/api/dist/db/migrations.js';
const [sourcePath,profilePath,outputPath]=process.argv.slice(2);assert(sourcePath&&profilePath&&outputPath,'Provide comparison.json profile.json report.json');
const database=new URL(process.env.RETURN_WORKFLOW_TEST_DATABASE_URL??'');assert(['localhost','127.0.0.1'].includes(database.hostname)&&database.pathname==='/crm_returns_test','Local isolated database only');
const source=JSON.parse(fs.readFileSync(sourcePath,'utf8').replace(/^\uFEFF/,'')),profile=JSON.parse(fs.readFileSync(profilePath,'utf8').replace(/^\uFEFF/,''));
const schema='returns_preview_'+createHash('sha256').update(migrations.slice(103).join('')+fs.readFileSync(new URL('./returns-finance-fixture.sql',import.meta.url),'utf8').replaceAll('\r\n','\n')).digest('hex').slice(0,12);
database.searchParams.set('options','-c search_path='+schema);process.env.DATABASE_URL=database.toString();
const pool=new pg.Pool({connectionString:database.toString()}),c=await pool.connect();let corePool;
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const rowDigest=rows=>digest(rows.map(r=>JSON.stringify(canonical(r))).sort());
const checkpoint=async()=>({
 rows:(await c.query('SELECT count(*)::int AS n,sum(signed_quantity)::text AS units,sum(amount_cents)::text AS cents FROM return_legacy_rows r JOIN return_legacy_revisions v ON v.id=r.revision_id AND v.active')).rows[0],
 raw:digest((await c.query('SELECT r.fingerprint,r.occurrence,r.raw_payload FROM return_legacy_rows r JOIN return_legacy_revisions v ON v.id=r.revision_id AND v.active ORDER BY r.row_number')).rows),
 payments:rowDigest((await c.query('SELECT p.customer_code,p.payment_key,p.payment_number,p.payment_date::text,p.amount::text,p.payment_type FROM customer_credit_payment_entries p JOIN customer_credit_snapshots s ON s.id=p.snapshot_id AND s.is_active ORDER BY p.payment_key,p.id')).rows),
 operations:(await c.query('SELECT (SELECT count(*)::int FROM return_cases) AS cases,(SELECT count(*)::int FROM return_items) AS items,(SELECT COALESCE(sum(quantity),0)::int FROM return_items) AS pieces,(SELECT count(*)::int FROM return_credits) AS credits,(SELECT count(*)::int FROM return_stock_lots) AS stock,(SELECT count(*)::int FROM return_deliveries) AS deliveries')).rows[0]
});
try{
 assert.equal((await c.query('SELECT current_schema() AS name')).rows[0].name,schema);
 assert((await c.query("SELECT to_regclass('return_legacy_migration_reviews') AS name")).rows[0].name,'Start the current local preview first');
 assert.equal(new Set(source.rows.map(r=>r.revision_id)).size,1);assert.equal(source.rows[0].revision_id,profile.revision[0].id);
 await c.query('CREATE TABLE IF NOT EXISTS return_local_migration_receipt(source_hash text PRIMARY KEY)');
 const inputHash=digest({rows:source.rows,payments:source.payments,loaderVersion:'date-v3'});
 if(!(await c.query('SELECT 1 FROM return_local_migration_receipt WHERE source_hash=$1',[inputHash])).rowCount){
  const existing=(await c.query('SELECT id FROM return_cases')).rows;const owned=(await c.query('SELECT 1 FROM return_local_migration_receipt LIMIT 1')).rowCount;assert(!existing.length||(owned&&existing.every(r=>profile.cases.some(c=>c.id===r.id))),'Do not replace another local operating fixture');
  await c.query('BEGIN');
  await c.query('TRUNCATE return_cases,return_legacy_revisions,customer_credit_snapshots,customer_credit_payment_entries,return_local_migration_receipt CASCADE');
  for(let i=0;i<source.customers.length;i+=500)await c.query(`INSERT INTO customers(id,customer_code,display_name) SELECT x.id,x.customer_code,x.display_name FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,customer_code text,display_name text) ON CONFLICT(id) DO UPDATE SET customer_code=excluded.customer_code,display_name=excluded.display_name`,[JSON.stringify(source.customers.slice(i,i+500))]);
  const revision=profile.revision[0];await c.query(`INSERT INTO return_legacy_revisions(id,source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) VALUES($1,'/DEFEITOS - XP/坏品表 PLANILHA DEFEITOS 2026.xlsx','rehearsal',$2,$3,$4,$5,true)`,[revision.id,revision.source_revision,inputHash,revision.source_modified_at,source.rows.length]);
  for(let i=0;i<source.rows.length;i+=500)await c.query(`INSERT INTO return_legacy_rows(id,revision_id,sheet,row_number,fingerprint,anchor,occurrence,document,customer_code,customer_name,occurred_on,sku,description,signed_quantity,amount_cents,raw_status,raw_payload) SELECT x.id,x.revision_id,x.sheet,x.row_number,x.fingerprint,x.anchor,x.occurrence,x.document,x.customer_code,x.customer_name,x.occurred_on,x.sku,x.description,x.signed_quantity,x.amount_cents,x.raw_status,x.raw_payload FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,revision_id uuid,sheet text,row_number int,fingerprint text,anchor text,occurrence int,document text,customer_code text,customer_name text,occurred_on text,sku text,description text,signed_quantity numeric,amount_cents bigint,raw_status text,raw_payload jsonb)`,[JSON.stringify(source.rows.slice(i,i+500))]);
  for(const s of source.snapshots)await c.query(`INSERT INTO customer_credit_snapshots(id,is_active,source_file_name,source_file_updated_at) VALUES($1,true,$2,$3)`,[s.id,s.source_file_name,s.source_file_updated_at]);
  for(let i=0;i<source.payments.length;i+=500)await c.query(`INSERT INTO customer_credit_payment_entries(id,snapshot_id,customer_id,customer_code,payment_key,payment_number,payment_date,amount,payment_type) SELECT x.id,x.snapshot_id,x.customer_id,x.customer_code,x.payment_key,x.payment_number,x.payment_date,x.amount,x.payment_type FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,snapshot_id uuid,customer_id uuid,customer_code text,payment_key text,payment_number text,payment_date date,amount numeric,payment_type text)`,[JSON.stringify(source.payments.slice(i,i+500).map(p=>({...p,payment_date:p.payment_date.slice(0,10)})))]);
  for(const r of profile.cases){
   const customerId=r.events.find(e=>e.action==='received')?.data.customerId;assert(customerId,'Native receipt must retain its original customer identity');assert(!r.items?.length,'This rehearsal expects the original unitemized production receipt');
   await c.query(`INSERT INTO return_cases(id,protocol_number,request_id,request_hash,customer_id,received_at,receiver_id,receiver_name,declared_quantity,received_quantity,volumes,location,notes,stage,assignee_id,due_at,next_action) OVERRIDING SYSTEM VALUE VALUES($1,$2,$9,$10,$3,$4,'00000000-0000-0000-0000-000000000001','Cópia local para ensaio',0,$5,1,$6,$7,$8,'00000000-0000-0000-0000-000000000001','2026-12-10T12:00:00Z','Ensaio local de migração')`,[r.id,Number(r.protocol.slice(3)),customerId,r.received_at,r.received_quantity,r.location,r.notes,r.stage,r.events.find(e=>e.action==='received').data.requestId,digest(r.events.find(e=>e.action==='received').data)]);
  }
  await c.query("SELECT setval(pg_get_serial_sequence('return_cases','protocol_number'),COALESCE((SELECT max(protocol_number) FROM return_cases),1))");
  await c.query('INSERT INTO return_local_migration_receipt VALUES($1)',[inputHash]);await c.query('COMMIT');
 }
 const before=await checkpoint();
 assert.equal(before.raw,digest(source.rows.map(r=>({fingerprint:r.fingerprint,occurrence:r.occurrence,raw_payload:r.raw_payload}))),'Raw source copy differs');
 assert.equal(before.payments,rowDigest(source.payments.map(p=>({customer_code:p.customer_code,payment_key:p.payment_key,payment_number:p.payment_number,payment_date:p.payment_date.slice(0,10),amount:p.amount,payment_type:p.payment_type}))),'Financial copy differs');
 const service=await import('../apps/api/dist/modules/returns/returnLegacyMigrationService.js');corePool=(await import('../apps/api/dist/db/client.js')).pool;
 const first=await service.automaticallyReconcileReturnLegacy(),second=await service.automaticallyReconcileReturnLegacy();assert.equal(first,second,'Identical retries must reuse the run');
 const after=await checkpoint();assert.deepEqual(after,before,'Migration changed source, financial records or operational facts');
 const summary=await service.returnLegacyMigrationSummary(c),queue=await service.returnLegacyMigrationQueue(c,'',1);
 const reviews=(await c.query('SELECT count(*)::int AS total,count(*) FILTER(WHERE active)::int AS active FROM return_legacy_migration_reviews')).rows[0];assert.equal(reviews.total,source.rows.length);assert.equal(reviews.active,source.rows.length);
 assert.equal(summary.counts.total,source.rows.length);assert.equal(summary.counts.unclassified,0);
 const report={checkedAt:new Date().toISOString(),schema,sourceRevision:profile.revision[0].source_revision,inputHash,before,after,summary,reviewGroups:queue.total,allSourceRowsClassified:true,repeatedRunReused:true,noDuplicatedReviews:true,financialRecordsUnchanged:true,operatingFactsUnchanged:true};
 fs.writeFileSync(outputPath,JSON.stringify(report,null,2));console.log(JSON.stringify({schema,sourceRevision:report.sourceRevision,counts:summary.counts,groups:queue.total,financialDocuments:summary.summary.linkedFinancialDocuments,unchangedFacts:true}));
}catch(error){await c.query('ROLLBACK').catch(()=>{});throw error;}finally{c.release();await pool.end();if(corePool)await corePool.end();}
