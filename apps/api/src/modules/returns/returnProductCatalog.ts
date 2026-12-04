import type {Pool,PoolClient} from 'pg';
import type {ReturnCatalogProduct} from '@olist-crm/shared';
import {factoryProfiles} from './returnFactoryPolicies.js';
import {normalizeFactoryToken} from '@olist-crm/shared';
import {HttpError} from '../../lib/httpError.js';
export async function returnProductCatalog(client:Pool|PoolClient,search:string,caseId?:string):Promise<ReturnCatalogProduct[]>{
 if(search.trim().length<2)return [];
 // Restrict raw source codes first so the resolved view can use its customer index; keep its canonical filter for label-specific corrections.
 const customer=caseId?(await client.query('SELECT c.customer_code,ARRAY(SELECT c.customer_code UNION SELECT source_customer_code FROM customer_identity_corrections WHERE canonical_customer_code=c.customer_code) AS source_codes FROM return_cases r JOIN customers c ON c.id=r.customer_id WHERE r.id=$1',[caseId])).rows[0]:null;
 if(caseId&&!customer)throw new HttpError(404,'Protocolo não encontrado');
 const rows=(await client.query(`WITH source_sales AS MATERIALIZED(SELECT order_number,customer_code,source_system,quantity,unit_price,sku,item_description,sale_date FROM resolved_sales_raw WHERE source_customer_code=ANY($4::text[]) AND customer_code=$1 AND lower(COALESCE(order_status,''))<>'cancelado'),
 preferred AS(SELECT DISTINCT ON(order_number,customer_code) order_number,customer_code,source_system FROM source_sales ORDER BY order_number,customer_code,CASE WHEN source_system='supabase_2026' THEN 1 ELSE 2 END,source_system),
 active_revision AS(SELECT id FROM return_legacy_revisions WHERE active),
 aliases AS(SELECT a.sku,a.canonical_sku FROM return_sku_aliases a JOIN active_revision v ON v.id=a.revision_id WHERE NOT a.ambiguous),
 active_catalog AS(SELECT c.* FROM return_price_catalog c JOIN active_revision v ON v.id=c.revision_id),
 archived AS(SELECT DISTINCT ON(upper(trim(r.raw_payload->>'B'))) upper(trim(r.raw_payload->>'B')) AS sku,r.raw_payload->>'A' AS model,r.raw_payload->>'F' AS color,r.raw_payload->>'G' AS quality,r.raw_payload->>'E' AS frame FROM return_legacy_archive_rows r JOIN return_legacy_archives a ON a.id=r.archive_id WHERE r.sheet='Modelos' AND COALESCE(r.raw_payload->>'B','')<>'' ORDER BY upper(trim(r.raw_payload->>'B')),a.created_at DESC,r.row_number),
 catalog AS(SELECT c.sku,c.model,c.color,c.quality,COALESCE(a.frame,'') AS frame FROM active_catalog c LEFT JOIN archived a ON a.sku=c.sku UNION ALL SELECT a.* FROM archived a WHERE NOT EXISTS(SELECT 1 FROM active_catalog c WHERE c.sku=a.sku)),
 customer_sales AS(SELECT DISTINCT ON(upper(trim(s.sku))) upper(trim(s.sku)) AS sku,COALESCE(s.item_description,'') AS model FROM source_sales s JOIN preferred p ON p.order_number=s.order_number AND p.customer_code=s.customer_code AND p.source_system=s.source_system WHERE s.customer_code=$1 AND s.quantity>0 AND s.unit_price>0 AND trim(COALESCE(s.sku,''))<>'' ORDER BY upper(trim(s.sku)),s.sale_date DESC NULLS LAST,s.order_number DESC,s.item_description),
 purchased AS(SELECT upper(trim(h.sku)) AS sku FROM return_price_history h JOIN active_revision v ON v.id=h.revision_id WHERE h.customer_code=$1 AND h.quantity>0 AND h.weighted_cents>0 AND NOT h.invalid UNION SELECT sku FROM customer_sales),
 purchased_keys AS(SELECT DISTINCT COALESCE(a.canonical_sku,p.sku) AS sku FROM purchased p LEFT JOIN aliases a ON a.sku=p.sku),
 products AS(SELECT * FROM catalog UNION ALL SELECT p.sku,COALESCE(s.model,''),'','','' FROM purchased p LEFT JOIN customer_sales s ON s.sku=p.sku WHERE NOT EXISTS(SELECT 1 FROM catalog c WHERE upper(trim(c.sku))=p.sku))
 SELECT p.sku,COALESCE(p.model,'') AS model,COALESCE(p.color,'') AS color,COALESCE(p.quality,'') AS quality,COALESCE(p.frame,'') AS frame,(b.sku IS NOT NULL) AS "purchasedByCustomer"
 FROM products p LEFT JOIN aliases a ON a.sku=upper(trim(p.sku)) LEFT JOIN purchased_keys b ON b.sku=COALESCE(a.canonical_sku,upper(trim(p.sku))) LEFT JOIN customer_sales s ON s.sku=upper(trim(p.sku))
 WHERE concat_ws(' ',p.sku,p.model,p.color,p.quality,p.frame,s.model) ILIKE $2
 ORDER BY "purchasedByCustomer" DESC,(lower(p.sku)=lower($3)) DESC,p.sku LIMIT 50`,[customer?.customer_code??null,'%'+search.trim().split(/\s+/).join('%')+'%',search.trim(),customer?.source_codes??[]])).rows;
 const profiles=await factoryProfiles(client);
 return rows.map(row=>{
  const tokens=String(row.model).toUpperCase().split(/[\s\[\]()*|,;]+/).filter(Boolean).map(normalizeFactoryToken);
  const found=profiles.filter(p=>!['OTHER','UNKNOWN'].includes(p.code)&&p.isActive&&[p.code,p.name,...p.aliases].some(a=>tokens.includes(normalizeFactoryToken(a))));
  return {...row,manufacturer:found.length===1?found[0]!.name:''};
 });
}
