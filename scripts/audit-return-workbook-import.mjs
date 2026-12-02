// Read-only proof of the imported source. No links, exclusions, money or stock are created.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

export function integrity(rows){
 const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
 const ordered=rows.map(row=>JSON.stringify(canonical(row))).sort();
 return {count:rows.length,sha256:createHash('sha256').update(ordered.join('\n')).digest('hex')};
}
export async function expectedWorkbook(source){
 const {readReturnWorkbook}=await import('../apps/api/dist/modules/returns/returnWorkbookReader.js');
 const b=await readReturnWorkbook(source);
 const reasons=new Map();
 for(const reason of b.pricing.reasons){const previous=reasons.get(reason.code);if(previous&&JSON.stringify(previous)!==JSON.stringify(reason))throw Error('Motivo repetido com regra divergente: '+reason.code);reasons.set(reason.code,reason);}
 return {sourceSha256:createHash('sha256').update(fs.readFileSync(source)).digest('hex'),
  rows:integrity(b.rows.map(r=>[r.sheet,r.row_number,r.fingerprint,r.occurrence])),
  auxiliary:integrity(b.auxiliary.map(r=>[r.sheet,r.rowNumber,r.searchText,r.rawPayload])),
  history:integrity(b.pricing.history.map(r=>[r.customerCode,r.sku,r.quantity,r.weightedCents,r.invalid])),
  catalog:integrity(b.pricing.catalog.map(r=>[r.sku,r.unitCents===null?null:String(r.unitCents),r.ambiguous,r.model,r.color,r.quality])),
  reasons:integrity([...reasons.values()].map(r=>[r.code,r.label,r.outcome])),reasonSourceRows:b.pricing.reasons.length,
  aliases:integrity(b.pricing.skuAliases.map(r=>[r.sku,r.canonicalSku,r.ambiguous])),
  formulaVersion:b.pricing.formulaVersion,salesThrough:b.pricing.salesThrough};
}
export async function auditActiveImport(client,expected,sourceRevision){
 // The caller must supply a client inside a READ ONLY REPEATABLE READ transaction.
 const revision=(await client.query('SELECT id,source_revision,row_count,imported_at FROM return_legacy_revisions WHERE active')).rows;
 if(revision.length!==1||revision[0].source_revision!==sourceRevision)throw Error('A versão ativa mudou; obtenha e confira novamente a origem');
 const id=revision[0].id,checks={};
 const queries={rows:'SELECT sheet,row_number,fingerprint,occurrence FROM return_legacy_rows WHERE revision_id=$1',auxiliary:'SELECT sheet,row_number,search_text,raw_payload FROM return_legacy_auxiliary_rows WHERE revision_id=$1',history:'SELECT customer_code,sku,quantity::text,weighted_cents::text,invalid FROM return_price_history WHERE revision_id=$1',catalog:'SELECT sku,unit_cents::text,ambiguous,model,color,quality FROM return_price_catalog WHERE revision_id=$1',reasons:'SELECT code,label,outcome FROM return_reason_rules WHERE revision_id=$1',aliases:'SELECT sku,canonical_sku,ambiguous FROM return_sku_aliases WHERE revision_id=$1'};
 for(const [key,sql] of Object.entries(queries)){
  const rows=(await client.query({text:sql,values:[id],rowMode:'array'})).rows;
  const actual=integrity(rows);checks[key]={...actual,matching:actual.count===expected[key].count&&actual.sha256===expected[key].sha256};
 }
 if(Object.values(checks).some(c=>!c.matching))throw Error('Importação divergente: '+JSON.stringify(checks));
 return {checkedAt:new Date().toISOString(),sourceRevision,sourceSha256:expected.sourceSha256,revision:revision[0],checks,readOnly:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [source,output]=process.argv.slice(2);if(!source||!output)throw Error('Uso: node scripts/audit-return-workbook-import.mjs origem.xlsx esperado.json');
 const expected=await expectedWorkbook(source);fs.writeFileSync(output,JSON.stringify(expected,null,2));console.log(JSON.stringify(expected));
}
