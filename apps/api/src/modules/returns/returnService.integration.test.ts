import {createHash} from 'node:crypto';
import {automaticallyReconcileReturnLegacy} from './returnLegacyMigrationService.js';
import {returnDispatchMigration} from '../../db/returnDispatchMigration.js';
import {returnLegacyMigrationReview} from '../../db/returnLegacyMigrationReview.js';
import {returnFinanceProjectionMigration} from '../../db/returnFinanceProjectionMigration.js';
import express from "express";
import fs from 'node:fs';
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
vi.hoisted(()=>{process.env.CUSTOMER_CREDIT_WORKBOOK_DIR='__returns_isolated_missing_workbook__';});
vi.mock('../whatsapp/evolutionService.js',()=>({sendWhatsappInstanceTextMessage:vi.fn().mockResolvedValue({key:{id:'provider-test-message'}})}));
vi.mock('../whatsapp/uazapiService.js',()=>({sendUazapiTextMessage:vi.fn().mockResolvedValue({messageid:'uazapi-test-message'})}));

vi.mock("../../db/client.js", async () => {
  const { Pool } = await import("pg");
  const connectionString = process.env.RETURN_WORKFLOW_TEST_DATABASE_URL;
  if (connectionString) {
    const url = new URL(connectionString);
    if (!["localhost","127.0.0.1"].includes(url.hostname) || url.pathname !== "/crm_returns_test") throw Error("Use only the isolated local crm_returns_test database");
  }
  const cache=new Map<string,string>();
  return { pool: new Pool({ connectionString: connectionString ?? "postgres://unused@127.0.0.1:1/unused", options: "-c search_path=returns_workflow_test" }),redis:{get:async(key:string)=>cache.get(key)??null,set:async(key:string,value:string)=>{cache.set(key,value);},del:async(key:string)=>cache.delete(key),flushall:async()=>cache.clear()} };
});

import { pool,redis } from "../../db/client.js";
import {getCustomerCreditDetail,getCustomerCreditOverview} from '../crm/customerCreditService.js';
import { returnWorkflowMigration } from "../../db/returnWorkflowMigration.js";
import { returnExecutionMigration } from "../../db/returnExecutionMigration.js";
import {returnFactoryMigration} from '../../db/returnFactoryMigration.js';
import {returnNativeMigration} from '../../db/returnNativeMigration.js';
import {returnNoticeAccessMigration} from '../../db/returnNoticeAccessMigration.js';
import {returnOperationsMigration} from '../../db/returnOperationsMigration.js';
import {returnFinanceMigration} from '../../db/returnFinanceMigration.js';
import {getReturnFinancialContributions,deriveReturnContribution} from './returnFinancialProjection.js';
import {sendWhatsappInstanceTextMessage} from '../whatsapp/evolutionService.js';
import { HttpError } from "../../lib/httpError.js";
import {invitationRoutes,publicShipmentRoutes} from './returnShipments.js';
import {returnDeadline} from '@olist-crm/shared';
import { returnRoutes } from "./returnRoutes.js";

const operatorId = "10000000-0000-4000-8000-000000000001";
const customerId = "20000000-0000-4000-8000-000000000001";
let grants = ["returns.view","returns.manage"];
const app = express();
app.use(express.json({ limit: "8mb" }));
app.use((req,_res,next) => {
  if (req.headers.authorization === "Bearer operator") req.user = { id: operatorId,name: "Isis",email: "isis@test.invalid",role: "MANAGER",appRole: "operacional",permissions: grants };
  if(req.headers.authorization==='Bearer technician')req.user={id:'10000000-0000-4000-8000-000000000002',name:'Técnico de teste',email:'tech@test.invalid',role:'SELLER',appRole:'viewer',permissions:['returns.view','returns.manage']};
  next();
});
app.use("/invite",invitationRoutes);
app.use("/declaration",publicShipmentRoutes);
app.use("/api/returns",returnRoutes);
app.use((error: unknown,_req: express.Request,res: express.Response,_next: express.NextFunction) => {
  res.status(error instanceof HttpError ? error.statusCode : error instanceof z.ZodError ? 400 : 500).json({ message: String(error) });
});
const post = (path: string,body: object) => request(app).post(`/api/returns${path}`).set("Authorization","Bearer operator").send(body);
const get = (path: string) => request(app).get(`/api/returns${path}`).set("Authorization","Bearer operator");
const receipt = (quantity = 5) => ({ requestId: crypto.randomUUID(),customerId,receivedAt:"2026-11-16T09:00:00-03:00",declaredQuantity:quantity,receivedQuantity:quantity,volumes:1,location:"Recebimento, caixa 12",notes:"" });
const item = (version: number,quantity = 5) => ({ version,model:"IP-11 LCD",sku:"CX156-1",quantity,frame:"S/A",color:"Preto",manufacturer:"XP",outcome:"approved",reason:"",testNotes:"Inspeção e teste de imagem realizados" });
async function start(quantity = 5) {
  const created = (await post("",receipt(quantity))).body;
  const assigned = (await request(app).patch(`/api/returns/${created.id}`).set("Authorization","Bearer operator").send({ version:created.version,assigneeId:operatorId,dueAt:"2026-11-17T15:00:00-03:00",nextAction:"Identificar e testar",location:"Bancada de triagem",receivedQuantity:quantity,correctionReason:"" })).body;
  const result = await post(`/${created.id}/actions`,{ version:assigned.version,action:"start_triage" });
  expect(result.status).toBe(200);
  return result.body;
}
async function finished(quantity=3,outcome='external_analysis'){
 let d=await start(quantity);d=(await post(`/${d.id}/items`,{...item(d.version,quantity),outcome,manufacturer:outcome==='external_analysis'?'VV':'XP',reason:'Conferência técnica'})).body;
 const result=await post(`/${d.id}/actions`,{version:d.version,action:'complete_triage'});expect(result.status).toBe(200);return result.body;
}
const execution=(d:any,operation:string,input:object={})=>post(`/${d.id}/execution/${operation}`,{requestId:crypto.randomUUID(),version:d.version,...input});
async function operate(d:any,operation:string,input:object={}){const r=await execution(d,operation,input);expect(r.status,r.body.message).toBe(200);return r.body;}
async function repair(d:any,grade='new',seal=''){
 const run=async(op:string,input:object)=>{const r=await post(`/${d.id}/native/${op}`,{requestId:crypto.randomUUID(),version:d.version,...input});expect(r.status,r.body.message).toBe(200);d=r.body;};
 await run('repair_assign',{dispositionId:d.execution.dispositions[0].id,assigneeId:operatorId,dueAt:'2026-12-10T12:00:00Z',notes:'Recuperação e teste técnico solicitados'});
 const job=(await get('/'+d.id+'/native')).body.repairs[0];await run('repair_complete',{jobId:job.id,jobVersion:job.version,grade,seal,testNotes:'Imagem e touch conferidos após recuperação'});return d;
}
const occurredAt='2026-11-17T12:00:00Z';
const batchInput=(cases:any[])=>({requestId:crypto.randomUUID(),manufacturer:'VV',lotReference:'VV-LOTE-'+crypto.randomUUID(),sentAt:occurredAt,dueAt:'2026-12-10T12:00:00Z',reference:'MAN-'+crypto.randomUUID(),carrier:'Transportadora / comprovante 123',fromLocation:'Recebimento XP',lines:cases.map(d=>({caseId:d.id,itemId:d.items[0].id,version:d.version,quantity:d.items[0].quantity}))});
async function dispatch(d:any){const r=await post('/factory-batches',batchInput([d]));expect(r.status,r.body.message).toBe(201);return (await get('/'+d.id)).body;}
const resultInput=(d:any,quantity:number,decision='approved',compensation='replacement')=>({lineId:d.execution.factoryLines.find((l:any)=>!l.voidedAt).id,quantity,decision,compensation,reason:'Laudo conferido',originalReport:'原始报告',translation:'Parecer traduzido e conferido',reference:crypto.randomUUID(),occurredAt,approvalReference:compensation==='none'&&decision==='approved'?'GESTAO-123':''});
const noticeInput={channel:'phone',recipient:'Cliente identificado',summary:'Resumo do resultado informado ao cliente',reference:'Atendimento confirmado',occurredAt};

describe.runIf(Boolean(process.env.RETURN_WORKFLOW_TEST_DATABASE_URL))("return workflow with real PostgreSQL",() => {
  it('prioritizes this customer purchases without mixing customers, cancelled sales or duplicate sources',async()=>{
   const d=(await post('',receipt())).body,otherCustomer=crypto.randomUUID();
   await pool.query("INSERT INTO customers VALUES($1,'CL-OTHER','Outro cliente')",[otherCustomer]);
   const other=(await post('',{...receipt(),customerId:otherCustomer})).body;
   const revision=(await pool.query("INSERT INTO return_legacy_revisions(source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) VALUES('/local','catalog-test','catalog-test','hash',NOW(),1,true) RETURNING id")).rows[0].id;
   await pool.query("INSERT INTO return_price_snapshots(revision_id,formula_version,source_formula,catalog_range) VALUES($1,'test','test','SISTEMA!B:G')",[revision]);
   await pool.query(`INSERT INTO return_price_catalog(revision_id,sku,unit_cents,model,color,quality) SELECT $1,sku,5000,'SM-A20 '||sku,'Preto','ORI' FROM unnest(ARRAY['A-GENERAL','Z-BOUGHT','H-HISTORY','I-INVALID','C-CANCEL','Y-OTHER','NEW-ALIAS']) sku`,[revision]);
   await pool.query("INSERT INTO return_price_history VALUES($1,'CL-TESTE','H-HISTORY',2,10000,false),($1,'CL-TESTE','I-INVALID',2,10000,true),($1,'CL-TESTE','OLD-ALIAS',1,5000,false)",[revision]);
   await pool.query("INSERT INTO return_sku_aliases VALUES($1,'OLD-ALIAS','NEW-ALIAS',false)",[revision]);
   await pool.query(`INSERT INTO resolved_sales_raw(customer_code,sku,quantity,unit_price,source_system,sale_date,order_number,order_status,item_description) VALUES
    ('CL-TESTE','Z-BOUGHT',2,50,'supabase_2026','2026-12-01','ORDER-1','VALID','SM-A20 VV'),
    ('CL-TESTE','Z-BOUGHT',2,50,'olist_v2','2026-12-01','ORDER-1','Enviado','SM-A20 VV'),
    ('CL-TESTE','C-CANCEL',3,50,'supabase_2026','2026-12-01','ORDER-C','Cancelado','SM-A20'),
    ('CL-OTHER','Y-OTHER',4,50,'supabase_2026','2026-12-01','ORDER-O','VALID','SM-A20'),
    ('CL-TESTE','ONLY-SALE',1,60,'supabase_2026','2026-12-02','ORDER-S','VALID','SM-A20 fora do catálogo')`);
   await pool.query("UPDATE resolved_sales_raw SET source_customer_code=customer_code");
   await pool.query("INSERT INTO customer_identity_corrections VALUES('CL-OLD','CL-TESTE')");
   await pool.query("INSERT INTO resolved_sales_raw(customer_code,sku,quantity,unit_price,source_system,sale_date,order_number,order_status,item_description,source_customer_code) VALUES('CL-TESTE','CORRECTED',1,10,'supabase_2026','2026-11-19','CORRECTION-1','VALID','A20 corrected customer','CL-OLD'),('CL-OTHER','ONLY-OTHER',1,10,'supabase_2026','2026-11-19','CORRECTION-2','VALID','A20 belongs to another customer','CL-OLD')");
   const response=await get('/product-catalog?search=a20&caseId='+d.id);expect(response.status,response.body.message).toBe(200);expect(response.body.find((r:any)=>r.sku==='CORRECTED').purchasedByCustomer).toBe(true);expect(response.body.some((r:any)=>r.sku==='ONLY-OTHER')).toBe(false);
   const rows=response.body,bySku=new Map(rows.map((r:any)=>[r.sku,r]));
   for(const sku of ['Z-BOUGHT','H-HISTORY','NEW-ALIAS','ONLY-SALE'])expect(bySku.get(sku)).toMatchObject({purchasedByCustomer:true});
   for(const sku of ['A-GENERAL','C-CANCEL','I-INVALID','Y-OTHER'])expect(bySku.get(sku)).toMatchObject({purchasedByCustomer:false});
   expect(rows.filter((r:any)=>r.sku==='Z-BOUGHT')).toHaveLength(1);expect(rows.slice(0,rows.filter((r:any)=>r.purchasedByCustomer).length).every((r:any)=>r.purchasedByCustomer)).toBe(true);
   expect(rows.every((r:any)=>!('unitCents' in r)&&!('unit_price' in r))).toBe(true);
   const theirs=(await get('/product-catalog?search=a20&caseId='+other.id)).body;expect(theirs.find((r:any)=>r.sku==='Y-OTHER').purchasedByCustomer).toBe(true);expect(theirs.find((r:any)=>r.sku==='Z-BOUGHT').purchasedByCustomer).toBe(false);
   const general=(await get('/product-catalog?search=a20')).body;expect(general.every((r:any)=>!r.purchasedByCustomer)).toBe(true);expect(general.some((r:any)=>r.sku==='ONLY-SALE')).toBe(false);
   expect((await get('/product-catalog?search=a20&caseId='+crypto.randomUUID())).status).toBe(404);expect((await get('/product-catalog?search=a20&caseId=invalid')).status).toBe(400);
   expect((await get('/product-catalog?search=a&caseId='+d.id)).body).toEqual([]);
   expect((await request(app).get('/api/returns/product-catalog?search=a20&caseId='+d.id).set('Authorization','Bearer technician')).status).toBe(200);
   expect((await pool.query('SELECT count(*)::int AS n FROM return_items')).rows[0].n).toBe(0);expect((await pool.query('SELECT count(*)::int AS n FROM return_credits')).rows[0].n).toBe(0);
  });
  it('saves a worksheet atomically and replays a lost response without duplicate rows',async()=>{
    const d=await start(5),fields=({...item(d.version,2)});delete (fields as Partial<typeof fields>).version;
    const changes=[{kind:'add',id:crypto.randomUUID(),fields},{kind:'add',id:crypto.randomUUID(),fields:{...fields,quantity:3,model:'Outro modelo'}}];
    const input={requestId:crypto.randomUUID(),version:d.version,changes};
    const saved=await post(`/${d.id}/items-sheet`,input);expect(saved.status,saved.body.message).toBe(200);expect(saved.body.items).toHaveLength(2);
    expect(saved.body.items.map((i:any)=>i.id).sort()).toEqual(changes.map(c=>c.id).sort());
    const replay=await post(`/${d.id}/items-sheet`,input);expect(replay.status,replay.body.message).toBe(200);expect(replay.body.version).toBe(saved.body.version);expect(replay.body.items).toHaveLength(2);
    const other=await start(5);expect((await post(`/${other.id}/items-sheet`,input)).status).toBe(409);
    expect((await post(`/${d.id}/items-sheet`,{...input,changes:[...changes,changes[0]]})).status).toBe(400);
  });
  it('rolls back all worksheet rows and audit events when a later factory is invalid',async()=>{
    const d=await start(2),{version:_,...fields}=item(d.version,1);
    await pool.query("UPDATE return_factory_profiles SET is_active=false WHERE code='VV'");
    const response=await post(`/${d.id}/items-sheet`,{requestId:crypto.randomUUID(),version:d.version,changes:[{kind:'add',id:crypto.randomUUID(),fields},{kind:'add',id:crypto.randomUUID(),fields:{...fields,manufacturer:'VV'}}]});
    await pool.query("UPDATE return_factory_profiles SET is_active=true WHERE code='VV'");
    expect(response.status).toBe(400);expect(response.body.message).toContain('Linha 2');const after=(await get('/'+d.id)).body;expect(after.version).toBe(d.version);expect(after.items).toHaveLength(0);expect(after.events).toHaveLength(d.events.length);
  });
  it('checks final worksheet quantity and supports redistribution and removal without intermediate overflow',async()=>{
    let d=await start(5);const {version:_,...fields}=item(d.version,2);const a=crypto.randomUUID(),b=crypto.randomUUID();
    d=(await post(`/${d.id}/items-sheet`,{requestId:crypto.randomUUID(),version:d.version,changes:[{kind:'add',id:a,fields},{kind:'add',id:b,fields:{...fields,quantity:3}}]})).body;
    let response=await post(`/${d.id}/items-sheet`,{requestId:crypto.randomUUID(),version:d.version,changes:[{kind:'update',id:a,fields:{...fields,quantity:4}},{kind:'update',id:b,fields:{...fields,quantity:1}}]});expect(response.status,response.body.message).toBe(200);d=response.body;expect(d.itemQuantity).toBe(5);
    response=await post(`/${d.id}/items-sheet`,{requestId:crypto.randomUUID(),version:d.version,changes:[{kind:'update',id:a,fields:{...fields,quantity:5}},{kind:'remove',id:b}]});expect(response.status,response.body.message).toBe(200);expect(response.body.items).toHaveLength(1);expect(response.body.items[0].quantity).toBe(5);
  });
  it('rejects stale, foreign and unauthorized worksheet writes and hands triage back to its real coordinator',async()=>{
    await pool.query('UPDATE return_transition_settings SET coordinator_id=$1 WHERE id=1',[operatorId]);
    let d=await start(1),other=await start(1);const {version:_,...fields}=item(d.version,1),line=crypto.randomUUID();
    const saved=await post(`/${d.id}/items-sheet`,{requestId:crypto.randomUUID(),version:d.version,changes:[{kind:'add',id:line,fields}]});expect(saved.status,saved.body.message).toBe(200);
    expect((await post(`/${d.id}/items-sheet`,{requestId:crypto.randomUUID(),version:d.version,changes:[{kind:'remove',id:line}]})).status).toBe(409);
    expect((await post(`/${other.id}/items-sheet`,{requestId:crypto.randomUUID(),version:other.version,changes:[{kind:'update',id:line,fields}]})).status).toBe(404);
    expect((await post(`/${other.id}/items-sheet`,{requestId:crypto.randomUUID(),version:other.version,changes:[{kind:'add',id:line,fields}]})).status).toBe(409);
    d=(await post(`/${d.id}/actions`,{version:saved.body.version,action:'complete_triage'})).body;expect(d.work.coordinator.name).toBe('Isis');expect(d.work.tasks.find((t:any)=>t.id==='solution').owner.id).toBe(operatorId);
    const queue=(await get('')).body;expect(queue.items.find((r:any)=>r.id===d.id).work).toEqual(d.work);
    expect((await post(`/${d.id}/items-sheet`,{requestId:crypto.randomUUID(),version:d.version,changes:[{kind:'remove',id:line}]})).status).toBe(409);
    grants=['returns.view'];expect((await post(`/${other.id}/items-sheet`,{requestId:crypto.randomUUID(),version:other.version,changes:[{kind:'add',id:crypto.randomUUID(),fields}]})).status).toBe(403);
  });
  beforeAll(async () => {
    await pool.query("CREATE SCHEMA IF NOT EXISTS returns_workflow_test");
    await pool.query(`CREATE TABLE profiles(id uuid PRIMARY KEY,email text,full_name text,role text,is_active boolean);
      CREATE TABLE customers(id uuid PRIMARY KEY,customer_code text,display_name text);
      CREATE TABLE user_permissions(user_id uuid,permission_key text,allowed boolean);
      CREATE TABLE permissions(key text PRIMARY KEY,name text,description text);
      CREATE TABLE role_permissions(role text,permission_key text,PRIMARY KEY(role,permission_key));
      CREATE TABLE whatsapp_instances(id uuid PRIMARY KEY,display_label text,phone_number text,status text,is_default boolean,assigned_user_id uuid,assigned_user_name text,last_health_status text,provider text,instance_name text,evolution_base_url text,evolution_api_key text,uazapi_base_url text,uazapi_token text);
      CREATE TABLE customer_credit_snapshots(id uuid PRIMARY KEY,is_active boolean);
      CREATE TABLE customer_credit_payment_entries(snapshot_id uuid,customer_id uuid,payment_key text,amount numeric,payment_number text,payment_type text);
      CREATE TABLE resolved_sales_raw(customer_code text,sku text,quantity numeric,unit_price numeric,source_system text,sale_date date,order_number text,order_status text,item_description text,source_customer_code text);
      CREATE TABLE customer_identity_corrections(source_customer_code text,canonical_customer_code text);
      INSERT INTO profiles VALUES('${operatorId}','isis@test.invalid','Isis','operacional',true);
      INSERT INTO profiles VALUES('10000000-0000-4000-8000-000000000002','tech@test.invalid','Técnico de teste','viewer',true);
      INSERT INTO customers VALUES('${customerId}','CL-TESTE','Cliente de teste');`);
    await pool.query(fs.readFileSync(new URL('../../../../../scripts/returns-finance-fixture.sql',import.meta.url),'utf8'));
    await pool.query(returnWorkflowMigration);
    await pool.query(returnExecutionMigration);
    await pool.query(returnFactoryMigration);
    await pool.query(returnNativeMigration);
    await pool.query(returnNoticeAccessMigration);
    await pool.query(returnOperationsMigration);
    await pool.query(returnFinanceMigration);
    await pool.query(returnFinanceProjectionMigration);
    await pool.query(returnLegacyMigrationReview);
    await pool.query(returnDispatchMigration);
  });
  beforeEach(async () => {
    await redis.del('crm:customer_credit:overview:v4');
    grants=["returns.view","returns.manage"];
    await pool.query("TRUNCATE return_attachments,return_events,return_items,return_cases,return_commands RESTART IDENTITY CASCADE");
    await pool.query("DELETE FROM user_permissions");
    await pool.query("INSERT INTO user_permissions VALUES('10000000-0000-4000-8000-000000000002','returns.view',true),('10000000-0000-4000-8000-000000000002','returns.manage',true)");
    await pool.query('TRUNCATE return_legacy_revisions,return_legacy_exclusions,return_legacy_links,return_price_overrides,return_legacy_archives,resolved_sales_raw,customer_identity_corrections,customer_credit_payment_entries,customer_credit_snapshots,whatsapp_instances CASCADE');
    await pool.query("UPDATE return_transition_settings SET authority='parallel',last_error='',last_success_at=NULL,coordinator_id=NULL,version=1");
    vi.mocked(sendWhatsappInstanceTextMessage).mockReset().mockResolvedValue({key:{id:'provider-test-message'}});
  });
  afterAll(async () => { await pool.query("DROP SCHEMA returns_workflow_test CASCADE");await pool.end(); });

  it('validates the selected purchase, the warranty boundary and a one-time declaration',async()=>{
    grants=['returns.invite'];
    const issue=await request(app).post('/invite').set('Authorization','Bearer operator').send({customerId});
    expect(issue.status).toBe(200);
    const token=issue.body.token, purchase={order:'PED-123',model:'Tela A20',sku:'A20',date:'2026-11-06'};
    await pool.query("INSERT INTO resolved_sales_raw VALUES('CL-TESTE','A20',2,99,'supabase_2026','2026-11-06','PED-123','VALID','Tela A20','CL-TESTE')");
    await pool.query('UPDATE return_deadline_rules SET weekdays=true,warranty_days=1 WHERE singleton');
    try{
      // Friday + one weekday = Monday. The shipment date, not the receiving date, decides the cutoff.
      expect(returnDeadline(purchase.date,1,true)).toBe('2026-11-09');
      const body={token,sentOn:'2026-11-10',lines:[{model:'Tela A20',defect:'Sem imagem',quantity:1,lot:'',purchase}]};
      const send=(payload:object)=>request(app).post('/declaration/submit').send(payload);
      expect((await send(body)).status).toBe(400);
      body.sentOn='2026-11-09';
      expect((await send(body)).status).toBe(200);
      expect((await send(body)).status).toBe(200);
      expect((await send({...body,sentOn:'2026-11-08'})).status).toBe(409);
      expect((await request(app).post('/declaration/purchases').send({token,search:'A20'})).status).toBe(409);
      expect((await get('/shipments')).status).toBe(403);
    }finally{await pool.query('UPDATE return_deadline_rules SET weekdays=false,warranty_days=NULL WHERE singleton');}
  });
  it('checks an assigned shipment as the technician without losing the original declaration',async()=>{
    const tech='10000000-0000-4000-8000-000000000002';
    const issued=await pool.query("INSERT INTO return_customer_shipments(customer_id,issued_by,token_hash,sent_on,submitted_at,lines) VALUES($1,$2,$3,'2026-11-01',NOW(),$4) RETURNING id",[customerId,operatorId,crypto.randomUUID(),JSON.stringify([{model:'A20',quantity:3,defect:'Sem imagem',purchase:null,lot:''}])]);
    const input={...receipt(2),declaredQuantity:3,technicianId:tech,shipmentId:issued.rows[0].id};
    const received=await post('',input);
    expect(received.status,received.body.message).toBe(201);
    const id=received.body.id;
    expect((await post('',input)).body.id).toBe(id);
    expect((await post('',{...input,requestId:crypto.randomUUID()})).status).toBe(409);
    const started=await post('/'+id+'/actions',{action:'start_triage',version:received.body.version});
    expect(started.status,started.body.message).toBe(200);
    const check={requestId:crypto.randomUUID(),version:started.body.version,parts:[{model:'A20',quantity:2,note:'Faltou uma peça',vv:true}]};
    expect((await post('/shipments/case/'+id+'/check',check)).status).toBe(403);
    const checkAsTech=(data:object)=>request(app).post('/api/returns/shipments/case/'+id+'/check').set('Authorization','Bearer technician').send(data);
    expect((await checkAsTech({...check,parts:[{...check.parts[0],note:''}]})).status).toBe(400);
    const saved=await checkAsTech(check);
    expect(saved.status,saved.body.message).toBe(200);
    expect(saved.body.items[0]).toMatchObject({manufacturer:'VV',quantity:2,customerReportedDefect:'Sem imagem'});
    expect((await checkAsTech(check)).body.version).toBe(saved.body.version);
    const shipment=await get('/shipments/case/'+id);
    expect(shipment.body.lines[0].quantity).toBe(3);expect(shipment.body.checked[0].quantity).toBe(2);
  });
  it("requires access for reads, writes and private attachments", async () => {
    expect((await request(app).get("/api/returns")).status).toBe(401);
    grants=[];expect((await get("")).status).toBe(403);
    grants=["returns.view"];expect((await post("",receipt())).status).toBe(403);
    grants=["returns.manage"];expect((await get(`/${crypto.randomUUID()}/attachments/${crypto.randomUUID()}`)).status).toBe(403);
  });
  it("creates unique protocols, preserves distinct shipments and safely retries one receipt",async () => {
    const payload=receipt();
    const [a,b]=await Promise.all([post("",payload),post("",payload)]);
    expect(a.status).toBe(201);expect(b.status).toBe(201);expect(a.body.id).toBe(b.body.id);
    const c=await post("",receipt());expect(c.body.protocol).not.toBe(a.body.protocol);
    expect((await get("?stage=all")).body.total).toBe(2);
    expect((await post("",{...payload,receivedQuantity:4})).status).toBe(409);
    expect(a.body.events).toHaveLength(1);
  });
  it("rejects invalid customer/date/count and client-controlled authorship",async () => {
    for(const invalid of [{receivedQuantity:0},{receivedQuantity:1.5},{customerId:crypto.randomUUID()},{receivedAt:"2099-01-01T00:00:00Z"},{receiverName:"Someone else"}]) {
      expect((await post("",{...receipt(),...invalid})).status).toBe(400);
    }
    expect((await get("")).body.total).toBe(0);
  });
  it("requires assignment and deadline, respects individual permission denial",async () => {
    const d=(await post("",receipt())).body;
    expect((await post(`/${d.id}/actions`,{version:d.version,action:"start_triage"})).status).toBe(400);
    await pool.query("INSERT INTO user_permissions VALUES($1,'returns.manage',false),($1,'returns.logistics',false),($1,'returns.finance',false)",[operatorId]);
    expect((await get("/lookups")).body.people.some((p:{id:string})=>p.id===operatorId)).toBe(false);
    const res=await request(app).patch(`/api/returns/${d.id}`).set("Authorization","Bearer operator").send({version:d.version,assigneeId:operatorId,dueAt:null,nextAction:"Testar",location:"Bancada",receivedQuantity:5,correctionReason:""});
    expect(res.status).toBe(400);
  });
  it("keeps quantities and pending reviews visible, completes only the triage phase",async () => {
    let d=await start();
    expect((await post(`/${d.id}/items`,item(d.version,6))).status).toBe(400);
    expect((await post(`/${d.id}/items`,{...item(d.version),outcome:"refused",reason:""})).status).toBe(400);
    expect((await post(`/${d.id}/items`,{...item(d.version),outcome:"external_analysis",manufacturer:""})).status).toBe(400);
    d=(await post(`/${d.id}/items`,{...item(d.version,3),outcome:"external_analysis"})).body;
    expect(d.pendingQuantity).toBe(2);
    expect((await post(`/${d.id}/actions`,{version:d.version,action:"complete_triage"})).status).toBe(400);
    d=(await post(`/${d.id}/items`,{...item(d.version,2),outcome:"review"})).body;
    expect(d.pendingQuantity).toBe(2);
    expect((await post(`/${d.id}/actions`,{version:d.version,action:"complete_triage"})).status).toBe(400);
    const review=d.items.find((i: any)=>i.outcome==="review");
    d=(await request(app).put(`/api/returns/${d.id}/items/${review.id}`).set("Authorization","Bearer operator").send({...item(d.version,2),outcome:"refused",reason:"Flex rasgado"})).body;
    d=(await post(`/${d.id}/actions`,{version:d.version,action:"complete_triage"})).body;
    expect(d.stage).toBe("triage_completed");expect(d.pendingQuantity).toBe(0);expect(d.items).toHaveLength(2);
    expect(d.nextAction).toContain("coordenador");
    expect((await get("")).body.total).toBe(1);
    expect((await get("?stage=triage_completed")).body.total).toBe(1);
    expect((await post(`/${d.id}/items`,item(d.version))).status).toBe(409);
    expect((await post(`/${d.id}/actions`,{version:d.version,action:"reopen_triage"})).status).toBe(400);
    d=(await post(`/${d.id}/actions`,{version:d.version,action:"reopen_triage",reason:"Cliente enviou novo vídeo"})).body;
    expect(d.stage).toBe("triage");expect(d.events[0].data.reason).toBe("Cliente enviou novo vídeo");
  });
  it("rejects stale edits and serializes simultaneous item additions",async () => {
    const d=await start();
    const results=await Promise.all([post(`/${d.id}/items`,item(d.version,3)),post(`/${d.id}/items`,item(d.version,3))]);
    expect(results.map(r=>r.status).sort()).toEqual([200,409]);
    const current=(await get(`/${d.id}`)).body;
    expect(current.itemQuantity).toBe(3);expect(current.events.filter((e: any)=>e.action==="item_added")).toHaveLength(1);
  });
  it("audits corrected counts and never reduces a receipt below its registered items",async () => {
    let d=await start();d=(await post(`/${d.id}/items`,item(d.version,3))).body;
    const update={version:d.version,assigneeId:operatorId,dueAt:d.dueAt,nextAction:"Testar",location:"Bancada",receivedQuantity:4,correctionReason:""};
    expect((await request(app).patch(`/api/returns/${d.id}`).set("Authorization","Bearer operator").send(update)).status).toBe(400);
    const result=await request(app).patch(`/api/returns/${d.id}`).set("Authorization","Bearer operator").send({...update,correctionReason:"Recontagem conferida"});
    expect(result.status).toBe(200);expect(result.body.declaredQuantity).toBe(5);expect(result.body.receivedQuantity).toBe(4);
    expect(result.body.events[0].data.before.receivedQuantity).toBe(5);
    expect((await request(app).patch(`/api/returns/${d.id}`).set("Authorization","Bearer operator").send({...update,version:result.body.version,receivedQuantity:2,correctionReason:"Recontagem"})).status).toBe(400);
  });
  it("persists private evidence, rejects spoofed files and checks case ownership",async () => {
    let d=await start();
    expect((await post(`/${d.id}/attachments`,{version:d.version,name:"foto.jpg",contentType:"image/jpeg",contentBase64:Buffer.from("fake").toString("base64")})).status).toBe(400);
    const contentBase64=Buffer.from("%PDF-1.4\nTest evidence").toString("base64");
    d=(await post(`/${d.id}/attachments`,{version:d.version,name:"recebimento.pdf",contentType:"application/pdf",contentBase64})).body;
    expect(d.attachments).toHaveLength(1);expect(d.attachments[0].authorName).toBe("Isis");
    expect(JSON.stringify(d)).not.toContain(contentBase64);
    expect((await get(`/${d.id}/attachments/${d.attachments[0].id}`)).body.contentBase64).toBe(contentBase64);
    expect((await get(`/${crypto.randomUUID()}/attachments/${d.attachments[0].id}`)).status).toBe(404);
  });
  it("filters overdue and responsible cases, and removes items with audit history",async () => {
    let d=await start();d=(await post(`/${d.id}/items`,item(d.version,2))).body;
    expect((await get("?stage=overdue&mine=true")).body.total).toBe(1);
    expect((await get("?search=not-a-customer")).body.total).toBe(0);
    expect((await get(`?search=${d.protocol}`)).body.total).toBe(1);
    const res=await request(app).delete(`/api/returns/${d.id}/items/${d.items[0].id}`).set("Authorization","Bearer operator").send({version:d.version});
    expect(res.status).toBe(200);expect(res.body.pendingQuantity).toBe(5);expect(res.body.events[0].data.before.quantity).toBe(2);
  });

  it('dispatches a mixed two-customer manifest atomically, with retry and quantity protection',async()=>{
   grants.push('returns.logistics');let a=await finished(3),b=await finished(2);
   const otherCustomer='20000000-0000-4000-8000-000000000002';
   await pool.query("INSERT INTO customers VALUES($1,'CL-OUTRO','Outro cliente') ON CONFLICT(id) DO NOTHING",[otherCustomer]);
   await pool.query('UPDATE return_cases SET customer_id=$2 WHERE id=$1',[b.id,otherCustomer]);b=(await get('/'+b.id)).body;
   const input=batchInput([a,b]);
   const [one,two]=await Promise.all([post('/factory-batches',input),post('/factory-batches',input)]);
   expect(one.status).toBe(201);expect(two.body.id).toBe(one.body.id);expect(one.body.lines.map((l:any)=>l.customerCode).sort()).toEqual(['CL-OUTRO','CL-TESTE']);
   expect((await post('/factory-batches',{...input,reference:'Changed'})).status).toBe(409);
   expect((await post('/factory-batches',batchInput([a]))).status).toBe(409);
   a=(await get('/'+a.id)).body;
   expect((await post('/factory-batches',batchInput([a]))).status).toBe(400);
   expect((await get('/factory-available')).body).toEqual([]);
   expect(a.execution.progress.factoryPendingQuantity).toBe(3);expect(a.execution.receipts).toEqual([]);
   expect((await post(`/${a.id}/actions`,{version:a.version,action:'reopen_triage',reason:'Correção'})).status).toBe(409);
  });
  it('keeps partial decisions, original custody and compensation independent',async()=>{
   grants.push('returns.logistics');let d=await dispatch(await finished(3));
   d=await operate(d,'factory_result',resultInput(d,1,'approved','credit'));
   expect(d.execution.progress.factoryPendingQuantity).toBe(2);expect(d.execution.progress.supplierPendingQuantity).toBe(1);
   expect(d.execution.receipts).toEqual([]);expect(d.execution.credits).toEqual([]);
   expect((await execution(d,'factory_result',resultInput(d,3))).status).toBe(400);
   const line=d.execution.factoryLines[0],result=d.execution.results[0];
   const receipt={itemId:d.items[0].id,lineId:line.id,resultId:result.id,kind:'supplier_replacement',quantity:1,location:'XP',receivedBy:'Isis',reference:'REC-123',reason:'Conferido',approvalReference:'',occurredAt};
   expect((await execution(d,'physical_receipt',receipt)).status).toBe(400);
   d=await operate(d,'physical_receipt',{...receipt,resultId:null,kind:'original_returned'});
   expect(d.execution.progress.factoryPendingQuantity).toBe(2);expect(d.execution.progress.internalPendingQuantity).toBe(3);
   expect((await execution(d,'physical_receipt',{...receipt,resultId:null,kind:'factory_retained',quantity:3,approvalReference:'GESTAO'})).status).toBe(400);
  });
  it('separates finance authority, customer credit, supplier credit and exact official postings',async()=>{
   grants.push('returns.logistics');let d=await dispatch(await finished(2));
   d=await operate(d,'factory_result',resultInput(d,2,'approved','credit'));
   d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:d.execution.results[0].id,quantity:2,kind:'credit',reason:'Acordo autorizado',approvalReference:''});
   const sourceId=d.execution.resolutions[0].id;
   const input={party:'customer',sourceId,amountCents:12345,currency:'BRL',priceBasis:'Nota original, valor unitário conferido',approvalReference:'GESTAO-456'};
   expect((await execution(d,'credit_authorize',input)).status).toBe(403);
   grants=['returns.view','returns.finance'];
   expect((await execution(d,'credit_authorize',{...input,amountCents:123.45})).status).toBe(400);
   d=await operate(d,'credit_authorize',input);expect(d.execution.credits[0].amountCents).toBe(12345);
   const creditId=d.execution.credits[0].id;
   d=await operate(d,'credit_post',{creditId,officialSystem:'ERP',officialReference:'CR-123',occurredAt});
   expect(d.execution.progress.customerPendingQuantity).toBe(0);expect(d.execution.progress.supplierPendingQuantity).toBe(2);expect(d.execution.progress.financePendingCount).toBe(1);
   expect((await execution(d,'credit_post',{creditId,officialSystem:'ERP',officialReference:'CR-123',occurredAt})).status).toBe(400);
   d=await operate(d,'credit_authorize',{...input,party:'supplier',sourceId:d.execution.results[0].id});
   const supplier=d.execution.credits.find((c:any)=>c.party==='supplier');
   expect((await execution(d,'credit_post',{creditId:supplier.id,officialSystem:'erp',officialReference:'cr-123',occurredAt})).status).toBe(409);
   expect((await execution(d,'credit_reverse',{creditId,reason:'Correção',officialSystem:'',officialReference:'',occurredAt})).status).toBe(400);
   d=await operate(d,'credit_reverse',{creditId,reason:'Valor incorreto, estorno oficial conferido',officialSystem:'ERP',officialReference:'EST-123',occurredAt});
   expect(d.execution.progress.customerPendingQuantity).toBe(2);expect(d.execution.credits.find((c:any)=>c.id===creditId).officialReference).toBe('CR-123');
  });
  it('finishes partial factory return, partial delivery, custody, communication and close independently',async()=>{
   grants.push('returns.logistics');let d=await dispatch(await finished(3));
   d=await operate(d,'factory_result',resultInput(d,2));
   d=await operate(d,'factory_result',resultInput(d,1,'refused','none'));
   const approved=d.execution.results.find((r:any)=>r.decision==='approved'),refused=d.execution.results.find((r:any)=>r.decision==='refused');
   const receipt={itemId:d.items[0].id,lineId:d.execution.factoryLines[0].id,resultId:null,kind:'original_returned',quantity:1,location:'XP',receivedBy:'Isis',reference:'RET-001',reason:'Conferido fisicamente',approvalReference:'',occurredAt};
   d=await operate(d,'physical_receipt',receipt);
   d=await operate(d,'physical_receipt',{...receipt,kind:'factory_retained',quantity:2,reference:'RETENCAO-001',approvalReference:'Acordo fábrica confirmado'});
   d=await operate(d,'physical_receipt',{...receipt,kind:'supplier_replacement',quantity:2,resultId:approved.id,reference:'SUB-001'});
   const source=d.execution.receipts.find((r:any)=>r.kind==='supplier_replacement');
   d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:approved.id,quantity:2,kind:'replacement',reason:'Substituição aceita',approvalReference:''});
   d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:refused.id,quantity:1,kind:'return_original',reason:'Devolver recusa',approvalReference:''});
   const replacement=d.execution.resolutions.find((s:any)=>s.kind==='replacement'),original=d.execution.resolutions.find((s:any)=>s.kind==='return_original');
   const delivery={resolutionId:replacement.id,receiptId:source.id,quantity:1,method:'pickup',recipient:'Juari, documento conferido',tracking:'',reference:'RETIRADA-1',sentAt:occurredAt,deliveryProof:'Comprovante assinado'};
   d=await operate(d,'delivery',delivery);
   d=await operate(d,'delivery',{...delivery,method:'dispatch',reference:'DESP-1',tracking:'TRANS-123',deliveryProof:''});
   expect(d.execution.progress.deliveryPendingQuantity).toBe(2);
   expect((await execution(d,'close',{reason:'Conferido'})).status).toBe(400);
   expect((await execution(d,'delivery',delivery)).status).toBe(400);
   d=await operate(d,'delivery',{...delivery,resolutionId:original.id,receiptId:null,reference:'RETIRADA-2'});
   d=await operate(d,'notice',noticeInput);
   expect(d.execution.progress.customerComplete).toBe(false);
   const inTransit=d.execution.deliveries.find((e:any)=>e.method==='dispatch');
   d=await operate(d,'delivery_confirm',{deliveryId:inTransit.id,occurredAt,recipient:'Cliente confirmado',proof:'Canhoto de entrega TRANS-123'});
   expect(d.execution.progress.customerComplete).toBe(true);expect(d.execution.progress.internalComplete).toBe(true);expect(d.execution.progress.canClose).toBe(true);
   d=await operate(d,'close',{reason:'Conferência de todos os saldos e comprovantes'});expect(d.stage).toBe('closed');expect(d.closedAt).toBeTruthy();
   expect((await get('')).body.total).toBe(0);expect((await get('?stage=closed')).body.total).toBe(1);
   expect((await execution(d,'notice',noticeInput)).status).toBe(409);
   d=await operate(d,'reopen',{reason:'Cliente contestou a entrega'});expect(d.execution.progress.reviewCount).toBe(1);
   expect((await execution(d,'close',{reason:'Conferido'})).status).toBe(400);
   d=await operate(d,'review_resolve',{reviewId:d.execution.reviews[0].id,resolution:'Canhoto reconferido com o cliente; entrega confirmada'});
   expect(d.execution.progress.canClose).toBe(true);
  });
  it('keeps retained XP originals pending after customer credit, until internal work is confirmed',async()=>{
   grants.push('returns.logistics','returns.finance');let d=await finished(1,'approved');
   d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:1,kind:'credit',reason:'Crédito autorizado',approvalReference:''});
   d=await operate(d,'credit_authorize',{party:'customer',sourceId:d.execution.resolutions[0].id,amountCents:9900,currency:'BRL',priceBasis:'Nota original',approvalReference:'FIN-1'});
   d=await operate(d,'credit_post',{creditId:d.execution.credits[0].id,officialSystem:'ERP',officialReference:'CRED-1',occurredAt});
   d=await operate(d,'notice',noticeInput);expect(d.execution.progress.customerComplete).toBe(true);expect(d.execution.progress.internalComplete).toBe(false);
   d=await operate(d,'disposition',{itemId:d.items[0].id,receiptId:null,asset:'original',quantity:1,destination:'reconditioning',fromLocation:'Triagem',toLocation:'Bancada de reparo',custodian:'Técnico identificado',reference:'OS-1',reason:'Peça aceita em troca',testNotes:'Teste técnico registrado',occurredAt});
   expect((await execution(d,'close',{reason:'Conferido'})).status).toBe(400);
   d=await repair(d,'grade_1');d=await operate(d,'disposition_confirm',{dispositionId:d.execution.dispositions[0].id,occurredAt,receivedBy:'Responsável pelo estoque',proof:'OS-1 concluída, entrada de outlet OUT-1'});
   expect(d.execution.progress.canClose).toBe(false);expect(d.execution.progress.blockers).toContain('Registrar entrada das peças recuperadas no estoque após conferência');
   const stock=await post(`/${d.id}/native/stock_receive`,{requestId:crypto.randomUUID(),version:d.version,dispositionId:d.execution.dispositions[0].id,sku:d.items[0].sku,grade:'grade_1',seal:'',inspection:'Imagem e touch conferidos após recuperação',location:'Outlet A1',reference:'OUT-1'});expect(stock.status,stock.body.message).toBe(200);d=stock.body;
   expect(d.execution.progress.canClose).toBe(true);
   const count=d.execution.credits.length;await get('/'+d.id);await get('/'+d.id);expect((await get('/'+d.id)).body.execution.credits).toHaveLength(count);
  });
  it('caps XP stock sources, guards evidence ownership, replays safely and preserves void history',async()=>{
   grants.push('returns.logistics');let d=await finished(2,'approved');
   d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:2,kind:'replacement',reason:'Reposição do estoque',approvalReference:''});
   const input={requestId:crypto.randomUUID(),itemId:d.items[0].id,lineId:null,resultId:null,kind:'stock_replacement',quantity:1,location:'Expedição',receivedBy:'Isis',reference:'ESTOQUE-SAIDA-1-LINHA-1',reason:'Separação física conferida',approvalReference:'',occurredAt};
   const response=await execution(d,'physical_receipt',input);expect(response.status).toBe(200);
   expect((await execution(d,'physical_receipt',input)).status).toBe(200);d=response.body;
   expect((await execution(d,'physical_receipt',{...input,requestId:crypto.randomUUID(),reference:'ESTOQUE-SAIDA-2',quantity:2})).status).toBe(400);
   expect((await execution(d,'notice',{...noticeInput,evidenceId:crypto.randomUUID()})).status).toBe(400);
   const source=d.execution.receipts[0];
   d=await operate(d,'delivery',{resolutionId:d.execution.resolutions[0].id,receiptId:source.id,quantity:1,method:'dispatch',recipient:'Cliente',tracking:'RAST-1',reference:'SAIDA-1',sentAt:occurredAt,deliveryProof:''});
   expect((await execution(d,'void_record',{recordType:'receipt',recordId:source.id,reason:'Corrigir'})).status).toBe(400);
   d=await operate(d,'void_record',{recordType:'delivery',recordId:d.execution.deliveries[0].id,reason:'Despacho registrado por engano; peça ainda na XP'});
   expect(d.execution.deliveries[0].voidedAt).toBeTruthy();expect(d.events[0].action).toBe('void_record');
   d=await operate(d,'void_record',{recordType:'receipt',recordId:source.id,reason:'Corrigir documento de separação'});
   expect(d.execution.receipts[0].voidedAt).toBeTruthy();
  });
  it('lets finance assume post-triage responsibility but never technical work',async()=>{
   const financeId='10000000-0000-4000-8000-000000000009';
   await pool.query("INSERT INTO profiles VALUES($1,'finance@test.invalid','Financeiro','financeiro',true)",[financeId]);
   try{
    let d=await start(1);
    const assignment={version:d.version,assigneeId:financeId,dueAt:'2026-12-10T12:00:00Z',nextAction:'Conferir financeiro',location:'XP',receivedQuantity:1,correctionReason:''};
    expect((await request(app).patch('/api/returns/'+d.id).set('Authorization','Bearer operator').send(assignment)).status).toBe(400);
    d=(await post(`/${d.id}/items`,item(d.version,1))).body;
    d=(await post(`/${d.id}/actions`,{version:d.version,action:'complete_triage'})).body;
    const assigned=await request(app).patch('/api/returns/'+d.id).set('Authorization','Bearer operator').send({...assignment,version:d.version});
    expect(assigned.status).toBe(200);expect(assigned.body.assignee.id).toBe(financeId);
    expect((await post(`/${d.id}/actions`,{version:assigned.body.version,action:'reopen_triage',reason:'Revisão técnica'})).status).toBe(400);
   }finally{await pool.query('UPDATE return_cases SET assignee_id=NULL WHERE assignee_id=$1',[financeId]);await pool.query('DELETE FROM profiles WHERE id=$1',[financeId]);}
  });
  it('protects logistics from technician access and cancels only unconsumed mistaken manifests',async()=>{
   let d=await finished(1);const input=batchInput([d]);
   expect((await post('/factory-batches',input)).status).toBe(403);
   expect((await execution(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:1,kind:'not_applicable',reason:'No',approvalReference:'No'})).status).toBe(403);
   grants.push('returns.logistics');let batch=(await post('/factory-batches',input)).body;d=(await get('/'+d.id)).body;
   const payload={requestId:crypto.randomUUID(),reason:'Saída registrada por engano; peças conferidas ainda na XP',cases:[{id:d.id,version:d.version}]};
   batch=(await post(`/factory-batches/${batch.id}/cancel`,payload)).body;expect(batch.voidedAt).toBeTruthy();
   expect((await get('/factory-available')).body.some((i:any)=>i.caseId===d.id)).toBe(true);
   d=await dispatch((await get('/'+d.id)).body);d=await operate(d,'factory_result',resultInput(d,1));
   const id=d.execution.factoryLines.find((l:any)=>!l.voidedAt).batchId;
   expect((await post(`/factory-batches/${id}/cancel`,{...payload,requestId:crypto.randomUUID(),cases:[{id:d.id,version:d.version}]})).status).toBe(400);
  });
  const native=(d:any,op:string,input:object={})=>post(`/${d.id}/native/${op}`,{requestId:crypto.randomUUID(),version:d.version,...input});
  const nativeOk=async(d:any,op:string,input:object={})=>{const r=await native(d,op,input);expect(r.status,r.body.message).toBe(200);return r.body;};
  const nativeDetail=async(d:any)=>(await get('/'+d.id+'/native')).body;
  it('routes factory aliases and analysis seals without allowing technician overrides',async()=>{
   let d=await start(2);
   let r=await post(`/${d.id}/items`,{...item(d.version,1),manufacturer:'D.E.',seal:'J'});expect(r.status,r.body.message).toBe(200);d=r.body;
   expect(d.items[0]).toMatchObject({factoryCode:'DE',outcome:'external_analysis',factoryWorkflow:'external_individual'});
   expect((await post(`/${d.id}/items`,{...item(d.version,1),manufacturer:'VV',routingOverride:'Sem laudo da fábrica'})).status).toBe(403);
   expect((await post(`/${d.id}/items`,{...item(d.version,1),manufacturer:'',seal:'Y'})).status).toBe(400);
   r=await post(`/${d.id}/items`,{...item(d.version,1),manufacturer:'',seal:'Y',outcome:'pending'});expect(r.status).toBe(200);d=r.body;
   expect(d.items.find((i:any)=>i.seal==='Y').factoryCode).toBe('UNKNOWN');
   expect((await post(`/${d.id}/actions`,{version:d.version,action:'complete_triage'})).status).toBe(400);
   expect((await get('?stage=all&factory=DE')).body.total).toBe(1);
  });
  it('reserves a VV lot, edits its membership, sends once and then freezes its manifest',async()=>{
   grants.push('returns.logistics');let a=await finished(2),b=await finished(1);
   const input={...batchInput([a]),state:'assembling'};
   expect((await post('/factory-batches',{...input,lotReference:''})).status).toBe(400);
   let batch=(await post('/factory-batches',input)).body;expect(batch.state).toBe('assembling');expect(batch.sentAt).toBeNull();
   a=(await get('/'+a.id)).body;
   expect((await execution(a,'factory_result',resultInput(a,1))).status).toBe(400);
   expect((await get('/factory-available')).body.some((l:any)=>l.caseId===a.id)).toBe(false);
   const edit={requestId:crypto.randomUUID(),version:batch.version,cases:[{id:a.id,version:a.version},{id:b.id,version:b.version}],lines:[...batchInput([a,b]).lines]};
   let response=await request(app).put(`/api/returns/factory-batches/${batch.id}/lines`).set('Authorization','Bearer operator').send(edit);expect(response.status,response.body.message).toBe(200);batch=response.body;expect(batch.lines).toHaveLength(2);
   const send={requestId:crypto.randomUUID(),version:batch.version,cases:batch.lines.map((l:any)=>({id:l.caseId,version:l.version})),sentAt:occurredAt,dueAt:input.dueAt,reference:'SAIDA-VV-TESTE',carrier:'Responsável da fábrica',fromLocation:'XP'};
   const sent=await post(`/factory-batches/${batch.id}/send`,send);expect(sent.status,sent.body.message).toBe(200);expect(sent.body.state).toBe('sent');
   expect((await post(`/factory-batches/${batch.id}/send`,send)).status).toBe(200);
   a=(await get('/'+a.id)).body;b=(await get('/'+b.id)).body;
   response=await request(app).put(`/api/returns/factory-batches/${batch.id}/lines`).set('Authorization','Bearer operator').send({...edit,requestId:crypto.randomUUID(),version:sent.body.version,cases:[{id:a.id,version:a.version},{id:b.id,version:b.version}]});expect(response.status).toBe(409);
   a=await operate(a,'factory_result',resultInput(a,1));expect(a.execution.results).toHaveLength(1);
  });
  it('keeps individual factory defaults, permits optional DE grouping from the source history, and never aliases STC to TC-OMG',async()=>{
   grants.push('returns.logistics');
   const make=async(manufacturer:string)=>{let d=await start(1);d=(await post(`/${d.id}/items`,{...item(d.version,1),manufacturer})).body;return (await post(`/${d.id}/actions`,{version:d.version,action:'complete_triage'})).body;};
   const de=await make('D.E.'),other=await make('DE'),stc=await make('STC');
   expect((await post('/factory-batches',{...batchInput([de,other]),manufacturer:'DE'})).status).toBe(400);
   const grouped=await post('/factory-batches',{...batchInput([other]),manufacturer:'DE',mode:'batch',lotReference:'DE-LOTE-7'});expect(grouped.status,grouped.body.message).toBe(201);expect(grouped.body.mode).toBe('batch');
   const response=await post('/factory-batches',{...batchInput([de]),manufacturer:'D.E.'});expect(response.status,response.body.message).toBe(201);expect(response.body.mode).toBe('individual');
   expect((await post('/factory-batches',{...batchInput([stc]),manufacturer:'TC-OMG'})).status).toBe(400);
   expect((await post('/factory-batches',{...batchInput([stc]),manufacturer:'STC',mode:'batch'})).status).toBe(400);
  });
  it('closes VV, DE, STC and TC-OMG through actual dispatch, refusal, physical return and customer pickup with conserved inventory',async()=>{
   grants.push('returns.logistics','returns.communicate');
   for(const manufacturer of ['VV','D.E.','STC','TC-OMG']){
    let d=await start(1);d=(await post('/'+d.id+'/items',{...item(d.version,1),manufacturer})).body;d=(await post('/'+d.id+'/actions',{version:d.version,action:'complete_triage'})).body;
    const batch=await post('/factory-batches',{...batchInput([d]),manufacturer});expect(batch.status,batch.body.message).toBe(201);d=(await get('/'+d.id)).body;
    let report=(await get('/inventory-report?search=CL-TESTE')).body;expect(report.items.find((r:any)=>r.caseId===d.id).atFactory).toBe(1);
    d=await operate(d,'factory_result',resultInput(d,1,'refused','none'));
    d=await operate(d,'physical_receipt',{itemId:d.items[0].id,lineId:d.execution.factoryLines[0].id,resultId:null,kind:'original_returned',quantity:1,location:'XP',receivedBy:'Isis',reference:'RET-'+manufacturer,reason:'Retorno físico conferido',approvalReference:'',occurredAt});
    report=(await get('/inventory-report?search=CL-TESTE')).body;expect(report.items.find((r:any)=>r.caseId===d.id)).toMatchObject({atFactory:0,awaitingDestination:1});
    d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:d.execution.results[0].id,quantity:1,kind:'return_original',reason:'Peça recusada devolvida ao cliente',approvalReference:''});
    d=await operate(d,'notice',noticeInput);d=await operate(d,'delivery',{resolutionId:d.execution.resolutions[0].id,receiptId:null,quantity:1,method:'pickup',recipient:'Cliente de teste',tracking:'',reference:'RETIRADA-'+manufacturer,sentAt:occurredAt,deliveryProof:'Retirada fictícia assinada'});
    d=await operate(d,'close',{reason:'Quantidade e destino conferidos'});expect(d.stage).toBe('closed');report=(await get('/inventory-report?search=CL-TESTE')).body;expect(report.items.find((r:any)=>r.caseId===d.id)).toMatchObject({quantity:1,atFactory:0,retained:0,delivered:1,awaitingDestination:0});
   }
   expect((await get('/inventory-report?from=2027-01-01')).body.total).toBe(0);
  });
  it('posts native credits, caps concurrent uses, audits reversals and holds mirrored legacy balances',async()=>{
   grants.push('returns.logistics','returns.finance');let d=await finished(1,'approved');
   d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:1,kind:'credit',reason:'Crédito confirmado',approvalReference:''});
   d=await operate(d,'credit_authorize',{party:'customer',sourceId:d.execution.resolutions[0].id,amountCents:12550,currency:'BRL',priceBasis:'Venda conferida',approvalReference:'FIN-123'});const creditId=d.execution.credits[0].id;
   expect((await native(d,'wallet_post',{creditId,exclusiveConfirmed:false,reason:'Conferido'})).status).toBe(400);
   const postInput={requestId:crypto.randomUUID(),version:d.version,creditId,exclusiveConfirmed:true,reason:'Crédito novo exclusivo do CRM, conferido sem duplicidade'};
   let response=await post(`/${d.id}/native/wallet_post`,postInput);expect(response.status,response.body.message).toBe(200);d=response.body;
   expect((await post(`/${d.id}/native/wallet_post`,postInput)).status).toBe(200);
   expect((await nativeDetail(d)).wallet).toHaveLength(1);expect(d.execution.credits[0].status).toBe('posted');
   const uses=await Promise.all([native(d,'wallet_apply',{creditId,amountCents:10000,reference:'PED-1',reason:'Abatimento no pedido 1'}),native(d,'wallet_apply',{creditId,amountCents:10000,reference:'PED-2',reason:'Abatimento no pedido 2'})]);expect(uses.map(r=>r.status).sort()).toEqual([200,409]);d=(await get('/'+d.id)).body;
   expect((await execution(d,'credit_reverse',{creditId,reason:'Revisão financeira',officialSystem:'',officialReference:'',occurredAt})).status).toBe(409);
   let n=await nativeDetail(d);const use=n.wallet.find((r:any)=>r.kind==='application');d=await nativeOk(d,'wallet_undo',{entryId:use.id,reference:'EST-USO-1',reason:'Pedido cancelado, uso desfeito'});
   const g=(await nativeDetail(d)).wallet.find((r:any)=>r.kind==='grant');
   const snapshot=crypto.randomUUID();await pool.query('INSERT INTO customer_credit_snapshots VALUES($1,true)',[snapshot]);await pool.query('INSERT INTO customer_credit_payment_entries VALUES($1,$2,$3,$4,$5,$6)',[snapshot,customerId,'PAG-EXATO',125.50,g.reference,'TROCA']);
   expect((await native(d,'wallet_apply',{creditId,amountCents:1,reference:'PED-3',reason:'Não pode duplicar saldo'})).status).toBe(409);
   expect((await native(d,'wallet_transfer',{creditId,paymentReference:'SEM-MATCH',reason:'Conferência do legado'})).status).toBe(409);
   d=await nativeOk(d,'wallet_transfer',{creditId,paymentReference:g.reference,reason:'Mesmo crédito conferido no legado; saldo nativo baixado'});
   n=await nativeDetail(d);expect(n.wallet.find((r:any)=>r.kind==='grant').balanceCents).toBe(0);
   expect((await pool.query('SELECT count(*)::int AS n FROM customer_credit_payment_entries')).rows[0].n).toBe(1);
  });
  it('qualifies recovered pieces, prevents overselling, restores unused separation and checks cancellation value',async()=>{
   grants.push('returns.logistics','returns.finance');let source=await finished(2,'resale');
   expect((await native(source,'cancellation',{itemId:source.items[0].id,resultId:null,quantity:1,saleReference:'VENDA-10',saleLine:'1',originalQuantity:2,unitCents:7500,inspection:'Venda e estado novo conferidos',approvalReference:'GESTAO-1'})).status).toBe(409);
   expect((await native(source,'cancellation',{itemId:source.items[0].id,resultId:null,quantity:2,saleReference:'VENDA-LIMITE',saleLine:'1',originalQuantity:2,unitCents:1e12,inspection:'Conferência de limite monetário',approvalReference:'GESTAO-1'})).status).toBe(409);
   source=await operate(source,'disposition',{itemId:source.items[0].id,receiptId:null,asset:'original',quantity:2,destination:'reconditioning',fromLocation:'Triagem',toLocation:'Kevin',custodian:'Kevin',reference:'RECOND-1',reason:'Recuperar para venda',testNotes:'Teste inicial documentado',occurredAt});
   expect((await execution(source,'disposition_confirm',{dispositionId:source.execution.dispositions[0].id,occurredAt,receivedBy:'Kevin',proof:'Não pode concluir antes do técnico'})).status).toBe(400);
   source=await repair(source,'new','Sem selo de análise');source=await operate(source,'disposition_confirm',{dispositionId:source.execution.dispositions[0].id,occurredAt,receivedBy:'Kevin',proof:'Recuperação concluída e testes de imagem/touch'});
   const aliasRevision=(await pool.query("INSERT INTO return_legacy_revisions(source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) VALUES('/local','sku-proof','SKU-1','hash',NOW(),1,true) RETURNING id")).rows[0].id;
   await pool.query("INSERT INTO return_price_snapshots(revision_id,formula_version,source_formula,catalog_range) VALUES($1,'v1','formula','SISTEMA!B:G')",[aliasRevision]);await pool.query("INSERT INTO return_sku_aliases VALUES($1,'CX156-1','CURRENT-1',false)",[aliasRevision]);
   expect((await native(source,'stock_receive',{dispositionId:source.execution.dispositions[0].id,sku:'WRONG-SKU',grade:'new',seal:'Sem selo de análise',inspection:'Inspeção sem identificação correta',location:'Estoque recuperado A1',reference:'ENT-WRONG'})).status).toBe(409);
   source=await nativeOk(source,'stock_receive',{dispositionId:source.execution.dispositions[0].id,sku:'CX156-1',grade:'new',seal:'Sem selo de análise',inspection:'Peças recuperadas e conferidas como novas',location:'Estoque recuperado A1',reference:'ENT-REC-1'});
   const lot=(await nativeDetail(source)).stock[0];expect(lot.availableQuantity).toBe(2);expect(lot.sku).toBe('CURRENT-1');
   await pool.query("INSERT INTO resolved_sales_raw(customer_code,sku,quantity,unit_price,source_system,sale_date,order_number,order_status) VALUES('CL-TESTE','CX156-1',2,75,'supabase_2026','2026-10-15','VENDA-10','VALID'),('CL-TESTE','CX156-1',2,90,'olist_v2','2026-10-15','VENDA-10','Enviado')");
   const sales=await get(`/${source.id}/sale-sources/${source.items[0].id}`);expect(sales.status,sales.body.message).toBe(200);expect(sales.body).toHaveLength(1);expect(sales.body[0].unitCents).toBe(7500);
   expect((await request(app).get(`/api/returns/${source.id}/sale-sources/${source.items[0].id}`).set('Authorization','Bearer technician')).status).toBe(403);
   const original={itemId:source.items[0].id,resultId:null,quantity:2,saleReference:sales.body[0].saleReference,saleLine:sales.body[0].saleLine,originalQuantity:2,unitCents:7500,saleSourceKey:sales.body[0].sourceKey,inspection:'Venda original e condição nova conferidas',approvalReference:'GESTAO-1'};
   expect((await native(source,'cancellation',{...original,unitCents:7400})).status).toBe(409);
   source=await nativeOk(source,'cancellation',original);expect((await pool.query('SELECT sale_source_evidence FROM return_sale_cancellations')).rows[0].sale_source_evidence.mode).toBe('crm');
   const resolution=source.execution.resolutions[0];expect(resolution.kind).toBe('sale_cancellation');expect(source.progress.financePendingCount).toBe(1);
   const credit={party:'customer',sourceId:resolution.id,amountCents:14999,currency:'BRL',priceBasis:'Cancelamento de venda',approvalReference:'FIN-CAN-1'};
   expect((await execution(source,'credit_authorize',credit)).status).toBe(400);source=await operate(source,'credit_authorize',{...credit,amountCents:15000});
   let dest=await finished(2,'approved');dest=await operate(dest,'resolution',{itemId:dest.items[0].id,resultId:null,quantity:2,kind:'replacement',reason:'Reposição autorizada',approvalReference:''});
   const issue={lotId:lot.id,itemId:dest.items[0].id,quantity:2,reference:'SEP-REC-1',reason:'Substituição conferida',location:'Bancada entrega',receivedBy:'Isis'};
   dest=await nativeOk(dest,'stock_issue',issue);expect(dest.execution.receipts[0].kind).toBe('stock_replacement');expect((await get('/stock')).body).toHaveLength(0);
   expect((await execution(dest,'void_record',{recordType:'receipt',recordId:dest.execution.receipts[0].id,reason:'Correção indevida'})).status).toBe(400);
   const move=(await nativeDetail(dest)).movements.find((m:any)=>m.kind==='issue');dest=await nativeOk(dest,'stock_return',{movementId:move.id,reference:'DEV-SEP-1',reason:'Separação não usada, devolvida fisicamente'});
   expect((await get('/stock')).body[0].availableQuantity).toBe(2);
   source=(await get('/'+source.id)).body;source=await nativeOk(source,'stock_transfer',{lotId:lot.id,location:'Estoque recuperado B2',custodian:'Isis',reference:'TRANSF-REC-1',reason:'Mudança de prateleira conferida'});
   source=await nativeOk(source,'stock_adjust',{lotId:lot.id,quantity:1,reference:'BAIXA-REC-1',reason:'Dano no manuseio documentado'});expect((await get('/stock')).body[0].availableQuantity).toBe(1);
   expect((await native(dest,'stock_issue',{...issue,reference:'SEP-REC-2'})).status).toBe(409);
  });
  it('only confirms notices with a provider id and never retries an uncertain send',async()=>{
   grants.push('returns.logistics','returns.communicate');let d=await finished(1,'approved');const instance=crypto.randomUUID();
   await pool.query("INSERT INTO whatsapp_instances(id,display_label,status,is_default,provider,instance_name,evolution_base_url,evolution_api_key) VALUES($1,'Remetente de teste','ACTIVE',true,'EVOLUTION','TEST','https://provider.test','test')",[instance]);
   const prepare=()=>post(`/${d.id}/notices`,{requestId:crypto.randomUUID(),version:d.version,instanceId:instance,destination:'5511999999999',message:'Protocolo de teste, não enviar a destinatário real'});
   let response=await prepare();expect(response.status,response.body.message).toBe(200);let id=response.body.id;d=(await get('/'+d.id)).body;
   expect((await post(`/${d.id}/notices/${id}/send`,{})).status).toBe(200);expect((await post(`/${d.id}/notices/${id}/send`,{})).status).toBe(200);expect(sendWhatsappInstanceTextMessage).toHaveBeenCalledTimes(1);
   d=(await get('/'+d.id)).body;expect(d.execution.notices).toHaveLength(1);
   vi.mocked(sendWhatsappInstanceTextMessage).mockResolvedValueOnce({});response=await prepare();id=response.body.id;d=(await get('/'+d.id)).body;
   expect((await post(`/${d.id}/notices/${id}/send`,{})).status).toBe(409);expect((await post(`/${d.id}/notices/${id}/send`,{})).status).toBe(409);expect(sendWhatsappInstanceTextMessage).toHaveBeenCalledTimes(2);
   expect((await nativeDetail(d)).messages.find((m:any)=>m.id===id).status).toBe('uncertain');expect((await get('/'+d.id)).body.execution.notices).toHaveLength(1);
   grants=grants.filter(p=>p!=='returns.communicate');expect((await post(`/${d.id}/notices/${id}/send`,{})).status).toBe(403);
  });
  it('links reviewed source rows once, detects changed revisions and blocks premature cutover',async()=>{
   grants.push('returns.logistics','returns.configure');let d=await finished(1,'approved');
   const rev=crypto.randomUUID(),row=crypto.randomUUID();await pool.query("INSERT INTO return_legacy_revisions(id,source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) VALUES($1,'/source.xlsx','file-test','rev-one','hash',NOW(),1,true)",[rev]);
   await pool.query("INSERT INTO return_legacy_rows(id,revision_id,sheet,row_number,fingerprint,anchor,occurrence,document,customer_code,customer_name,occurred_on,sku,description,signed_quantity,amount_cents,raw_status,raw_payload) VALUES($1,$2,'DEFEITOS',2,'fingerprint-one','anchor-one',1,'DEF-TESTE','CL-TESTE','Cliente de teste','2026-11-17','CX156-1','Tela',-1,-5000,'EM ANALISE','{}')",[row,rev]);
   expect((await get('/transition')).body.unresolved).toBe(1);
   const settings={version:1,sourcePath:'/DEFEITOS - XP/坏品表 PLANILHA DEFEITOS 2026.xlsx',sourceEnabled:true,authority:'crm',reason:'Conferência para corte'};
   expect((await request(app).put('/api/returns/transition/settings').set('Authorization','Bearer operator').send(settings)).status).toBe(409);
   const link={requestId:crypto.randomUUID(),rowId:row,revision:'rev-one',caseId:d.id,version:d.version,reason:'Recebimento conferido; mesma peça e cliente, sem repetir crédito'};
   expect((await post('/transition/review',link)).status).toBe(200);expect((await post('/transition/review',link)).status).toBe(200);expect((await get('/transition')).body.items[0].linkedCaseId).toBe(d.id);
   d=(await get('/'+d.id)).body;await pool.query("UPDATE return_legacy_revisions SET active=false WHERE id=$1",[rev]);
   await pool.query("INSERT INTO return_legacy_revisions(source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) VALUES('/source.xlsx','file-test','rev-two','hash-two',NOW(),0,true)");
   const changed=(await get('/transition')).body;expect(changed.conflicts).toHaveLength(1);d=(await get('/'+d.id)).body;expect(d.progress.blockers).toContain('Conferir vínculo cuja linha mudou ou saiu da planilha');
   expect((await post('/transition/resolve',{requestId:crypto.randomUUID(),linkId:changed.conflicts[0].id,caseVersion:d.version,reason:'Linha corrigida na origem; vínculo anterior encerrado para nova conferência'})).status).toBe(200);expect((await get('/transition')).body.conflicts).toHaveLength(0);
   expect((await pool.query('SELECT count(*)::int AS n FROM return_cases')).rows[0].n).toBe(1);expect((await pool.query('SELECT count(*)::int AS n FROM return_credits')).rows[0].n).toBe(0);
  });
  it('lets the assigned technician finish recovery without logistics or financial access',async()=>{
   grants.push('returns.logistics');let d=await finished(1,'resale');d=await operate(d,'disposition',{itemId:d.items[0].id,receiptId:null,asset:'original',quantity:1,destination:'reconditioning',fromLocation:'Triagem',toLocation:'Técnico',custodian:'Técnico de teste',reference:'REPARO-TECH',reason:'Recuperação solicitada',testNotes:'Inspeção inicial',occurredAt});
   d=await nativeOk(d,'repair_assign',{dispositionId:d.execution.dispositions[0].id,assigneeId:'10000000-0000-4000-8000-000000000002',dueAt:'2026-12-10T12:00:00Z',notes:'Recuperar e registrar imagem/touch'});expect(d.assignee.id).toBe('10000000-0000-4000-8000-000000000002');
   const job=(await nativeDetail(d)).repairs[0];
   for(const seal of ['1','2','J','S','Y']){const blocked=await request(app).post(`/api/returns/${d.id}/native/repair_complete`).set('Authorization','Bearer technician').send({requestId:crypto.randomUUID(),version:d.version,jobId:job.id,jobVersion:job.version,grade:'new',seal,testNotes:'Inspeção de condição nova declarada'});expect(blocked.status).toBe(409);}
   const response=await request(app).post(`/api/returns/${d.id}/native/repair_complete`).set('Authorization','Bearer technician').send({requestId:crypto.randomUUID(),version:d.version,jobId:job.id,jobVersion:job.version,grade:'grade_1',seal:'1',testNotes:'Imagem e touch testados após recuperação'});expect(response.status,response.body.message).toBe(200);d=response.body;expect(d.assignee.id).toBe(operatorId);
   expect((await request(app).post(`/api/returns/${d.id}/native/stock_receive`).set('Authorization','Bearer technician').send({})).status).toBe(403);
   expect((await request(app).get('/api/returns/wallet').set('Authorization','Bearer technician')).status).toBe(403);
  });
  it('serializes stock issues across different customer protocols without overselling',async()=>{
   grants.push('returns.logistics');let source=await finished(1,'approved');source=await operate(source,'disposition',{itemId:source.items[0].id,receiptId:null,asset:'original',quantity:1,destination:'stock',fromLocation:'Triagem',toLocation:'Estoque recuperado',custodian:'Isis',reference:'STOCK-CONC',reason:'Peça conferida',testNotes:'Imagem e touch testados',occurredAt});source=await operate(source,'disposition_confirm',{dispositionId:source.execution.dispositions[0].id,occurredAt,receivedBy:'Isis',proof:'Entrada conferida'});
   source=await nativeOk(source,'stock_receive',{dispositionId:source.execution.dispositions[0].id,sku:'CX156-1',grade:'grade_1',seal:'1',inspection:'Teste e condição conferidos',location:'A1',reference:'ENT-CONC'});const lot=(await nativeDetail(source)).stock[0];
   const make=async()=>{let d=await finished(1,'approved');return operate(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:1,kind:'replacement',reason:'Reposição conferida',approvalReference:''});};const a=await make(),b=await make();
   const issue=(d:any)=>native(d,'stock_issue',{lotId:lot.id,itemId:d.items[0].id,quantity:1,reference:'CONC-'+d.id,reason:'Separação para atendimento',location:'Entrega',receivedBy:'Isis'});
   const responses=await Promise.all([issue(a),issue(b)]);expect(responses.map(r=>r.status).sort()).toEqual([200,409]);expect((await get('/stock')).body).toHaveLength(0);expect((await pool.query("SELECT count(*)::int AS n FROM return_stock_movements WHERE kind='issue'")).rows[0].n).toBe(1);
  });
  it('returns completed triage to the configured coordinator rather than leaving the technician responsible',async()=>{
   grants.push('returns.logistics');await pool.query('UPDATE return_transition_settings SET coordinator_id=$1',[operatorId]);
   let d=await start(1);d=(await post(`/${d.id}/items`,item(d.version,1))).body;
   await pool.query('UPDATE return_cases SET assignee_id=$2 WHERE id=$1',[d.id,'10000000-0000-4000-8000-000000000002']);
   const r=await request(app).post(`/api/returns/${d.id}/actions`).set('Authorization','Bearer technician').send({version:d.version,action:'complete_triage'});
   expect(r.status,r.body.message).toBe(200);expect(r.body.assignee.id).toBe(operatorId);expect(r.body.nextAction).toContain('Conferir os destinos');
  });
  it('assigns Rick-style retests, protects the assignee and requires a separate recovery before physical completion',async()=>{
   grants.push('returns.logistics');let d=await finished(2,'approved');
   d=await operate(d,'disposition',{itemId:d.items[0].id,receiptId:null,asset:'original',quantity:2,destination:'technical_review',fromLocation:'Triagem',toLocation:'Bancada de reteste',custodian:'Rick',reference:'RETESTE-1',reason:'Separar peças aceitas como troca',testNotes:'Aguardando diagnóstico por modelo',occurredAt});
   expect((await execution(d,'disposition_confirm',{dispositionId:d.execution.dispositions[0].id,occurredAt,receivedBy:'Isis',proof:'Conferência física'})).status).toBe(400);
   let r=await post(`/${d.id}/native/inspection_assign`,{requestId:crypto.randomUUID(),version:d.version,dispositionId:d.execution.dispositions[0].id,assigneeId:'10000000-0000-4000-8000-000000000002',dueAt:'2026-12-10T12:00:00Z',notes:'Separar por modelo e retestar para destino'});expect(r.status,r.body.message).toBe(200);d=r.body;
   const job=(await get(`/${d.id}/native`)).body.inspections[0];
   const input={requestId:crypto.randomUUID(),version:d.version,jobId:job.id,jobVersion:job.version,recommendation:'reconditioning',seal:'2',testNotes:'Imagem aprovada; recuperação da moldura necessária'};
   grants=grants.filter(p=>p!=='returns.logistics');expect((await post(`/${d.id}/native/inspection_complete`,input)).status).toBe(409);
   r=await request(app).post(`/api/returns/${d.id}/native/inspection_complete`).set('Authorization','Bearer technician').send(input);expect(r.status,r.body.message).toBe(200);d=r.body;
   expect(d.assignee.id).toBe(operatorId);expect(d.execution.dispositions[0].destination).toBe('reconditioning');expect(d.execution.dispositions[0].completedAt).toBeNull();expect((await get('/stock')).body).toHaveLength(0);
   grants.push('returns.logistics');expect((await execution(d,'disposition_confirm',{dispositionId:d.execution.dispositions[0].id,occurredAt,receivedBy:'Isis',proof:'Conferência física'})).status).toBe(400);
   expect((await request(app).post(`/api/returns/${d.id}/native/stock_receive`).set('Authorization','Bearer technician').send({})).status).toBe(403);
  });
  it('calculates a customer credit from the current spreadsheet rule and revalidates values and revisions on authorization',async()=>{
   grants.push('returns.logistics','returns.finance');let d=await finished(2,'approved');d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:2,kind:'credit',reason:'Crédito por troca aprovada',approvalReference:''});const source=d.execution.resolutions[0].id;
   const revision=(await pool.query("INSERT INTO return_legacy_revisions(source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) SELECT source_path,'pricing-test','PRICE-1','hash',NOW(),1,true FROM return_transition_settings WHERE id=1 RETURNING id")).rows[0].id;
   await pool.query("INSERT INTO return_price_snapshots(revision_id,formula_version,source_formula,catalog_range,sales_through) VALUES($1,'weighted-out-round-0-catalog-6-v1','SUMPRODUCT / SUMPRODUCT','SISTEMA!B:G','2026-11-19')",[revision]);
   await pool.query("INSERT INTO return_price_history VALUES($1,'CL-TESTE','CX156-1',-2,-9500,false)",[revision]);await pool.query('UPDATE return_transition_settings SET last_success_at=NOW()');
   const quote=(await get(`/${d.id}/credit-quote/${source}`)).body;expect(quote).toMatchObject({unitCents:4800,amountCents:9600,quantity:2,revision:'PRICE-1',issue:null});
   expect((await request(app).get(`/api/returns/${d.id}/credit-quote/${source}`).set('Authorization','Bearer technician')).status).toBe(403);
   const authorization={party:'customer',sourceId:source,amountCents:quote.amountCents,currency:'BRL',priceBasis:'Untrusted client-supplied basis',approvalReference:'CALCULO-CRM-PRICE-1',useCalculation:true,quoteRevision:'PRICE-1'};
   expect((await execution(d,'credit_authorize',{...authorization,amountCents:9700})).status).toBe(409);expect((await execution(d,'credit_authorize',{...authorization,quoteRevision:'OLD'})).status).toBe(409);
   d=await operate(d,'credit_authorize',authorization);expect(d.execution.credits[0].priceBasis).toContain('Média ponderada');expect(d.execution.credits[0].priceBasis).not.toContain('Untrusted');
   await pool.query("UPDATE return_transition_settings SET last_error='Origem mudou'");expect((await get(`/${d.id}/credit-quote/${source}`)).body.issue).toContain('Atualização');
   await pool.query("UPDATE return_transition_settings SET authority='crm',source_enabled=false,last_success_at=NULL,last_error=''");
   await pool.query("UPDATE return_price_history SET quantity=2,weighted_cents=10000 WHERE revision_id=$1",[revision]);
   await pool.query("INSERT INTO resolved_sales_raw(customer_code,sku,quantity,unit_price,source_system,sale_date,order_number,order_status) VALUES('CL-TESTE','CX156-1',1,100,'supabase_2026','2026-11-20','NOVA-1','VALID'),('CL-TESTE','CX156-1',1,200,'olist_v2','2026-11-20','NOVA-1','Enviado'),('CL-TESTE','CX156-1',99,1,'supabase_2026','2026-11-18','ANTIGA-1','VALID'),('CL-TESTE','CX156-1',10,1000,'supabase_2026','2026-11-20','CANCELADA','Cancelado')");
   const nativeQuote=(await get(`/${d.id}/credit-quote/${source}`)).body;expect(nativeQuote.unitCents).toBe(6700);expect(nativeQuote.amountCents).toBe(13400);expect(nativeQuote.basis).toContain('vendas novas do CRM');expect(nativeQuote.evidence.extension).toEqual({quantity:'1',weightedCents:'10000'});
  });
  it('uses native catalogue maintenance for missing averages and applies structured reasons without treating resale as a return to the customer',async()=>{
   grants.push('returns.logistics');const revision=(await pool.query("INSERT INTO return_legacy_revisions(source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) SELECT source_path,'reason-test','REASONS-1','hash',NOW(),1,true FROM return_transition_settings WHERE id=1 RETURNING id")).rows[0].id;
   await pool.query("INSERT INTO return_price_snapshots(revision_id,formula_version,source_formula,catalog_range) VALUES($1,'v1','formula','SISTEMA!B:G')",[revision]);
   await pool.query("INSERT INTO return_reason_rules VALUES($1,'重新卖 Vender de novo','Tela Nova','resale')",[revision]);
   let d=await start(1);const r=await post(`/${d.id}/items`,{...item(d.version,1),outcome:'approved',reason:'',reasonCode:'重新卖 Vender de novo'});expect(r.status,r.body.message).toBe(200);d=r.body;expect(d.items[0].outcome).toBe('resale');expect(d.items[0].reasonCode).toBe('重新卖 Vender de novo');
   const price={sku:'CX156-1',unitCents:3610,version:0,reason:'Preço de catálogo conferido pela Isis'};expect((await post('/price-catalog',price)).status).toBe(200);expect((await post('/price-catalog',price)).status).toBe(409);expect((await get('/price-catalog?search=CX156')).body[0].unitCents).toBe(3610);
   expect((await request(app).post('/api/returns/price-catalog').set('Authorization','Bearer technician').send({...price,version:1})).status).toBe(403);
  });
  it('imports immutable raw history without creating operational money or stock and permits logistics to link only the same customer',async()=>{
   grants.push('returns.configure','returns.logistics');const archive={sourceName:'Arquivo de fornecedor preservado.xlsx',sourceSha256:'a'.repeat(64),rows:[{sheet:'DEFEITOS VV',rowNumber:2,payload:{A:'CL-TESTE',B:'IP11',C:2}}]};
   let r=await post('/transition/archives',archive);expect(r.status,r.body.message).toBe(200);const archivedId=r.body.id;expect((await post('/transition/archives',archive)).body.id).toBe(archivedId);expect((await post('/transition/archives',{...archive,rows:[{...archive.rows[0],payload:{C:3}}]})).status).toBe(409);
   const listing=await get('/transition/archives?source='+archivedId+'&search=IP11');expect(listing.status,listing.body.message).toBe(200);expect(listing.body.total).toBe(1);expect((await get('')).body.total).toBe(0);expect((await get('/stock')).body).toHaveLength(0);expect((await pool.query('SELECT count(*)::int AS n FROM return_credits')).rows[0].n).toBe(0);
   grants=grants.filter(p=>p!=='returns.configure');expect((await post('/transition/archives',archive)).status).toBe(403);
   expect((await post('/transition/review',{requestId:crypto.randomUUID(),rowId:crypto.randomUUID(),revision:'r',caseId:null,reason:'Exclusão não permitida'})).status).toBe(403);
  });
  it('keeps the actual financial API, cached overview and SQL consumers consistent through native use and legacy reconciliation',async()=>{
   grants.push('returns.logistics','returns.finance');let d=await finished(1,'approved');d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:1,kind:'credit',reason:'Crédito aprovado pela conferência',approvalReference:''});d=await operate(d,'credit_authorize',{party:'customer',sourceId:d.execution.resolutions[0].id,amountCents:5000,currency:'BRL',priceBasis:'Regra de preço conferida',approvalReference:'FIN-PROJECTION'});
   const snapshot=async(balance:number)=>{await pool.query('UPDATE customer_credit_snapshots SET is_active=false');const id=crypto.randomUUID();await pool.query('INSERT INTO customer_credit_snapshots(id,is_active) VALUES($1,true)',[id]);await pool.query("INSERT INTO customer_credit_snapshot_rows(snapshot_id,customer_id,customer_code,balance_amount,credit_limit,operational_state) VALUES($1,$2,'CL-TESTE',$3,200,'OWES')",[id,customerId,balance]);return id;};
   await snapshot(-100);expect((await getCustomerCreditOverview()).linkedRows.find(r=>r.customerId===customerId)?.debtAmount).toBe(100);
   const run=async(op:string,i:object)=>{const r=await post(`/${d.id}/native/${op}`,{requestId:crypto.randomUUID(),version:d.version,...i});expect(r.status,r.body.message).toBe(200);d=r.body;};
   await run('wallet_post',{creditId:d.execution.credits[0].id,exclusiveConfirmed:true,reason:'Uso exclusivo no sistema conferido'});
   const check=async(expectedBalance:number)=>{const detail=await getCustomerCreditDetail(customerId);expect(detail.row?.balanceAmount).toBe(expectedBalance);expect(detail.row?.creditLimit).toBe(200);const overview=await getCustomerCreditOverview();expect(overview.linkedRows.find(r=>r.customerId===customerId)?.balanceAmount).toBe(expectedBalance);const effective=(await pool.query('SELECT balance_amount FROM customer_credit_effective_rows r JOIN customer_credit_snapshots s ON s.id=r.snapshot_id WHERE s.is_active AND r.customer_id=$1',[customerId])).rows[0];expect(Number(effective.balance_amount)).toBe(expectedBalance);const entries=(await pool.query("SELECT * FROM return_wallet_entries WHERE customer_id=$1 AND party='customer' AND currency='BRL'",[customerId])).rows;const payments=(await pool.query('SELECT p.* FROM customer_credit_payment_entries p JOIN customer_credit_snapshots s ON s.id=p.snapshot_id AND s.is_active WHERE p.customer_id=$1',[customerId])).rows;const oracle=deriveReturnContribution(entries,payments),actual=(await getReturnFinancialContributions(pool,[customerId])).get(customerId)!;expect(actual.adjustmentCents).toBe(oracle.adjustmentCents);expect(actual.availableCents).toBe(oracle.availableCents);expect(actual.heldCents).toBe(oracle.heldCents);return detail.row!;};
   await check(-50);await check(-50);expect(Number((await pool.query('SELECT balance_amount FROM customer_credit_snapshot_rows')).rows[0].balance_amount)).toBe(-100);
   await run('wallet_apply',{creditId:d.execution.credits[0].id,amountCents:2000,reference:'ACERTO-PROJECTION-1',reason:'Aplicação no documento conferido'});const allocated=await check(-50);expect(allocated.returnsFinance?.availableAmount).toBe(30);expect(allocated.returnsFinance?.appliedAmount).toBe(20);
   const mirrored=await snapshot(-70),reference=(await get(`/${d.id}/native`)).body.wallet.find((e:any)=>e.kind==='grant').reference;
   await pool.query("INSERT INTO customer_credit_payment_entries(snapshot_id,customer_id,payment_key,payment_number,amount,payment_type) VALUES($1,$2,'mirror-proof',$3,30,'DEFEITO')",[mirrored,customerId,reference]);const held=await check(-50);expect(held.returnsFinance?.heldAmount).toBe(30);expect(held.returnsFinance?.adjustmentAmount).toBe(20);
   await run('wallet_transfer',{creditId:d.execution.credits[0].id,paymentReference:reference,reason:'Conciliação da parcela de saldo livre'});await check(-50);
   await snapshot(-100);const conflict=await check(-100);expect(conflict.returnsFinance?.reconciliationRequired).toBe(true);expect(conflict.availableCreditAmount).toBe(0);expect((await pool.query('SELECT count(*)::int AS n FROM customer_credit_effective_rows r JOIN customer_credit_snapshots s ON s.id=r.snapshot_id WHERE s.is_active AND NOT r.return_reconciliation_required')).rows[0].n).toBe(0);
  });
  it('reconciles several item credits to one linked legacy document, caps allocations and returns authority without creating money',async()=>{
   grants.push('returns.logistics','returns.finance');const docs=[] as any[];
   for(let n=0;n<3;n++){let d=await finished(1,'approved');d=await operate(d,'resolution',{itemId:d.items[0].id,resultId:null,quantity:1,kind:'credit',reason:'Crédito por peça conferido',approvalReference:''});d=await operate(d,'credit_authorize',{party:'customer',sourceId:d.execution.resolutions[0].id,amountCents:5000,currency:'BRL',priceBasis:'Preço de teste conferido',approvalReference:'FIN-MIRROR-'+n});docs.push(d);}
   const snapshot=crypto.randomUUID(),revision=crypto.randomUUID();await pool.query('INSERT INTO customer_credit_snapshots(id,is_active) VALUES($1,true)',[snapshot]);await pool.query("INSERT INTO customer_credit_snapshot_rows(snapshot_id,customer_id,customer_code,balance_amount,credit_limit,operational_state) VALUES($1,$2,'CL-TESTE',0,200,'UNUSED_CREDIT')",[snapshot,customerId]);await pool.query("INSERT INTO customer_credit_payment_entries VALUES($1,$2,'def-payment-key',100,'DEF-TESTE-100','DEFEITO')",[snapshot,customerId]);
   await pool.query("INSERT INTO return_legacy_revisions(id,source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) VALUES($1,'/source.xlsx','file','mirror-rev','hash',NOW(),3,true)",[revision]);
   for(let n=0;n<docs.length;n++){const row=crypto.randomUUID();await pool.query("INSERT INTO return_legacy_rows(id,revision_id,sheet,row_number,fingerprint,anchor,occurrence,document,customer_code,customer_name,occurred_on,sku,description,signed_quantity,amount_cents,raw_status,raw_payload) VALUES($1,$2,'DEFEITOS',$3,$4,$4,1,'DEF-TESTE-100','CL-TESTE','Cliente de teste','2026-11-17','CX156-1','Tela',-1,-5000,'OK','{}')",[row,revision,n+2,'mirror-row-'+n]);const r=await post('/transition/review',{requestId:crypto.randomUUID(),rowId:row,revision:'mirror-rev',caseId:docs[n].id,version:docs[n].version,reason:'Mesmo documento e peça conferidos pela coordenação'});expect(r.status,r.body.message).toBe(200);docs[n]=(await get('/'+docs[n].id)).body;}
   const run=async(n:number,op:string,extra:object)=>{const d=docs[n];const r=await post('/'+d.id+'/native/'+op,{requestId:crypto.randomUUID(),version:d.version,creditId:d.execution.credits[0].id,reason:'Documento financeiro conferido por peça',...extra});if(r.status===200)docs[n]=r.body;return r;};
   expect((await run(0,'wallet_post',{exclusiveConfirmed:true})).status).toBe(409);
   for(let n=0;n<2;n++)expect((await run(n,'wallet_reconcile',{paymentReference:'DEF-TESTE-100'})).status).toBe(200);
   expect((await run(2,'wallet_reconcile',{paymentReference:'DEF-TESTE-100'})).status).toBe(409);expect((await run(0,'wallet_apply',{amountCents:100,reference:'DUPLICADO'})).status).toBe(409);expect((await run(0,'wallet_release',{})).status).toBe(409);
   let contribution=(await getReturnFinancialContributions(pool,[customerId])).get(customerId)!;expect(contribution.adjustmentCents).toBe(0);expect(contribution.heldCents).toBe(10000);expect(contribution.issues).toEqual([]);
   await pool.query("UPDATE customer_credit_payment_entries SET amount=99");contribution=(await getReturnFinancialContributions(pool,[customerId])).get(customerId)!;expect(contribution.issues).toHaveLength(2);
   await pool.query('DELETE FROM customer_credit_payment_entries');for(let n=0;n<2;n++)expect((await run(n,'wallet_release',{})).status).toBe(200);
   contribution=(await getReturnFinancialContributions(pool,[customerId])).get(customerId)!;expect(contribution.adjustmentCents).toBe(10000);expect(contribution.availableCents).toBe(10000);expect((await pool.query("SELECT count(*)::int AS n FROM return_wallet_entries WHERE kind='grant'")).rows[0].n).toBe(2);expect((await getCustomerCreditDetail(customerId)).row?.balanceAmount).toBe(100);
  });
  it('pushes financial snapshot/customer filters to stored rows and preserves their original types and data',async()=>{
   const snapshot=crypto.randomUUID();await pool.query('INSERT INTO customer_credit_snapshots(id,is_active) VALUES($1,true)',[snapshot]);
   await pool.query("INSERT INTO customer_credit_snapshot_rows(snapshot_id,customer_id,customer_code,balance_amount,credit_limit,raw_payload) VALUES($1,$2,'CL-TESTE',-123.45,200,$3)",[snapshot,customerId,JSON.stringify({origin:'preserved',memo:'x'.repeat(20000)})]);
   const query='SELECT balance_amount,raw_payload FROM customer_credit_effective_rows WHERE snapshot_id=$1 AND customer_id=$2';
   const rows=(await pool.query(query,[snapshot,customerId])).rows;expect(rows).toHaveLength(1);expect(Number(rows[0].balance_amount)).toBe(-123.45);expect(rows[0].raw_payload.origin).toBe('preserved');
   const plan=(await pool.query('EXPLAIN (FORMAT JSON) '+query,[snapshot,customerId])).rows[0]['QUERY PLAN'][0].Plan;
   const nodes:any[]=[];const walk=(n:any)=>{nodes.push(n);for(const child of n.Plans??[])walk(child);};walk(plan);
   expect(nodes.some(n=>n['Relation Name']==='customer_credit_snapshot_rows'&&JSON.stringify(n).includes('snapshot_id'))).toBe(true);
   expect(nodes.some(n=>n['Function Name']==='jsonb_populate_record')).toBe(false);
   const columns=(await pool.query("SELECT a.attname,format_type(a.atttypid,a.atttypmod) AS type FROM pg_attribute a WHERE a.attrelid='customer_credit_effective_rows'::regclass AND a.attname='balance_amount'")).rows;expect(columns[0].type).toBe('numeric(14,2)');
  });
  it('protects video disputes and keeps simultaneous technical tasks visible to each technician',async()=>{
   grants.push('returns.logistics');let d=await start(2);let r=await post(`/${d.id}/items`,{...item(d.version,1),outcome:'no_defect',reason:'Teste não reproduziu o defeito',customerReportedDefect:'Imagem falha no aparelho do cliente',customerEvidenceReference:'VIDEO-ORIGINAL-1',testFinding:'not_reproduced'});expect(r.status,r.body.message).toBe(200);d=r.body;expect(d.items[0].outcome).toBe('review');expect((await post(`/${d.id}/actions`,{version:d.version,action:'complete_triage'})).status).toBe(400);
   d=await finished(2,'approved');d=await operate(d,'disposition',{itemId:d.items[0].id,receiptId:null,asset:'original',quantity:1,destination:'technical_review',fromLocation:'Triagem',toLocation:'Rick',custodian:'Rick',reference:'TASK-RICK',reason:'Reteste por modelo',testNotes:'Análise solicitada',occurredAt});d=await operate(d,'disposition',{itemId:d.items[0].id,receiptId:null,asset:'original',quantity:1,destination:'reconditioning',fromLocation:'Triagem',toLocation:'Kevin',custodian:'Kevin',reference:'TASK-KEVIN',reason:'Recuperação para estoque',testNotes:'Inspeção inicial',occurredAt});
   for(const [operation,destination,assignee] of [['inspection_assign','technical_review','10000000-0000-4000-8000-000000000002'],['repair_assign','reconditioning',operatorId]]){r=await post(`/${d.id}/native/${operation}`,{requestId:crypto.randomUUID(),version:d.version,dispositionId:d.execution.dispositions.find((x:any)=>x.destination===destination).id,assigneeId:assignee,dueAt:'2026-12-10T12:00:00Z',notes:'Trabalho técnico atribuído e conferido'});expect(r.status,r.body.message).toBe(200);d=r.body;}
   expect(d.assignee.id).toBe(operatorId);const mine=await request(app).get('/api/returns?mine=true&stage=active').set('Authorization','Bearer technician');expect(mine.status).toBe(200);expect(mine.body.items.some((x:any)=>x.id===d.id)).toBe(true);
  });
  it('grants a sender only for returns, audits it and blocks a revoked pending notice',async()=>{
   grants.push('returns.logistics','returns.communicate','returns.configure');let d=await finished(1,'approved');const instance=crypto.randomUUID();
   await pool.query("INSERT INTO whatsapp_instances(id,display_label,status,is_default,provider,instance_name,evolution_base_url,evolution_api_key) VALUES($1,'Canal de teste','ACTIVE',false,'EVOLUTION','TEST','https://provider.test','private-test-key')",[instance]);
   expect((await get('/notice-senders')).body).toHaveLength(0);
   const input={requestId:crypto.randomUUID(),instanceId:instance,userId:operatorId,allowed:true,previousAllowed:false,reason:'Canal aprovado pela coordenação de trocas'};
   let response=await post('/notice-sender-access',input);expect(response.status,response.body.message).toBe(200);expect(response.body.instances[0].grants).toEqual([{userId:operatorId,name:'Isis'}]);expect(JSON.stringify(response.body)).not.toContain('private-test-key');
   expect((await post('/notice-sender-access',input)).status).toBe(200);expect((await pool.query("SELECT count(*)::int AS n FROM return_settings_events WHERE resource='notice_sender_access'")).rows[0].n).toBe(1);
   expect((await get('/notice-senders')).body).toHaveLength(1);expect((await post('/notice-sender-access',{...input,requestId:crypto.randomUUID(),userId:'10000000-0000-4000-8000-000000000002'})).status).toBe(409);
   response=await post(`/${d.id}/notices`,{requestId:crypto.randomUUID(),version:d.version,instanceId:instance,destination:'5500000000000',message:'Teste local sem destinatário real'});expect(response.status,response.body.message).toBe(200);const noticeId=response.body.id;
   expect((await post('/notice-sender-access',{...input,requestId:crypto.randomUUID()})).status).toBe(409);
   expect((await post('/notice-sender-access',{...input,requestId:crypto.randomUUID(),allowed:false,previousAllowed:true,reason:'Vínculo revogado após conferência'})).status).toBe(200);expect((await get('/notice-senders')).body).toHaveLength(0);
   expect((await post(`/${d.id}/notices/${noticeId}/send`,{})).status).toBe(409);expect(sendWhatsappInstanceTextMessage).not.toHaveBeenCalled();expect((await pool.query('SELECT is_default,assigned_user_id FROM whatsapp_instances WHERE id=$1',[instance])).rows[0]).toEqual({is_default:false,assigned_user_id:null});
   grants=grants.filter(p=>p!=='returns.configure');expect((await post('/notice-sender-access',input)).status).toBe(403);expect((await get('/notice-sender-access')).status).toBe(403);
  });
  async function migrationFixture(input:Array<Record<string,any>>,payments:Array<{amount:string;number:string;date?:string}>=[]){
   const revision=crypto.randomUUID(),snapshot=crypto.randomUUID(),code='CL-TESTE';
   await pool.query(`INSERT INTO return_legacy_revisions(id,source_path,source_file_id,source_revision,source_hash,source_modified_at,row_count,active) VALUES($1,'/LOCAL.xlsx','fixture','revision-migration','hash',NOW(),$2,true)`,[revision,input.length]);
   await pool.query("INSERT INTO customer_credit_snapshots(id,is_active,source_file_updated_at) VALUES($1,true,'2026-11-30T12:00:00Z')",[snapshot]);
   for(const p of payments)await pool.query(`INSERT INTO customer_credit_payment_entries(snapshot_id,customer_id,customer_code,payment_key,payment_number,payment_date,amount,payment_type) VALUES($1,$2,$3,$4,$5,$6,$7,'TROCAS')`,[snapshot,customerId,code,'PAY-'+p.number,p.number,p.date??'2026-11-16',p.amount]);
   const occurrences=new Map<string,number>();let n=0;
   for(const extra of input){
    const r={customer:code,name:'Cliente de teste',document:'DEF - CL-TESTE 46300',date:'2026-11-16',sku:'CX156-1',model:'IP-11 LCD',quantity:-1,cents:-5000,note:null,refused:null,category:'Telas',...extra};
    const raw={A:r.document,B:r.customer?'OK':'',C:r.customer,D:r.date,E:r.quantity,F:r.model,G:r.sku,H:0,I:r.cents/100,J:r.name,K:r.note,L:r.refused,M:r.category,N:r.customer?'OK':'',O:r.sku||0,P:r.cents/100};
    const fingerprint=createHash('sha256').update(JSON.stringify(raw)).digest('hex'),occurrence=(occurrences.get(fingerprint)??0)+1;occurrences.set(fingerprint,occurrence);
    await pool.query(`INSERT INTO return_legacy_rows(revision_id,sheet,row_number,fingerprint,anchor,occurrence,document,customer_code,customer_name,occurred_on,sku,description,signed_quantity,amount_cents,raw_status,raw_payload) VALUES($1,'DEFEITOS',$2,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'',$13)`,[revision,++n+1,fingerprint,occurrence,r.document,r.customer,r.name,r.date,r.sku,r.model,r.quantity,r.cents,JSON.stringify(raw)]);
   }
   return {revision,snapshot};
  }

  it('migrates documentary history twice without duplicating source occurrences, pieces or credits',async()=>{
   grants.push('returns.logistics');await migrationFixture([{}, {}, {document:'DEF - CL-TESTE 46300USED',sku:'USED',model:'坏品抵账表',quantity:0,cents:10000},{document:'DEF -',customer:'',name:'',date:'',sku:'',model:'',quantity:0,cents:0}],[{amount:'100.00',number:'PAY100'}]);
   const before=(await pool.query('SELECT count(*)::int AS n,sum(amount)::text AS amount FROM customer_credit_payment_entries')).rows[0];
   const input={requestId:crypto.randomUUID(),revision:'revision-migration'},a=await post('/transition/reconcile',input);expect(a.status,a.body.message).toBe(200);
   expect((await post('/transition/reconcile',input)).body.runId).toBe(a.body.runId);expect((await post('/transition/reconcile',{...input,requestId:crypto.randomUUID()})).body.runId).toBe(a.body.runId);
   const page=(await get('/transition')).body;expect(page.reconciliation.counts).toMatchObject({total:4,automatic:4,needsReview:0});expect(page.reconciliation.summary.linkedFinancialDocuments).toBe(1);expect(page.reconciliation.summary.linkedFinancialCents).toBe('10000');
   expect((await pool.query('SELECT count(*)::int AS n FROM return_legacy_migration_reviews')).rows[0].n).toBe(4);expect((await pool.query('SELECT count(*)::int AS n FROM return_legacy_migration_runs')).rows[0].n).toBe(1);
   expect((await pool.query('SELECT count(*)::int AS n FROM return_cases UNION ALL SELECT count(*)::int FROM return_items UNION ALL SELECT count(*)::int FROM return_credits UNION ALL SELECT count(*)::int FROM return_stock_lots')).rows.map(r=>r.n)).toEqual([0,0,0,0]);
   expect((await pool.query('SELECT count(*)::int AS n,sum(amount)::text AS amount FROM customer_credit_payment_entries')).rows[0]).toEqual(before);
   const tech=await request(app).get('/api/returns/transition').set('Authorization','Bearer technician');expect(tech.status).toBe(200);expect(tech.body.reviewQueue).toBeNull();expect(tech.body.items.every((r:any)=>!r.migration?.evidence?.payment)).toBe(true);
   expect((await request(app).post('/api/returns/transition/reconcile').set('Authorization','Bearer technician').send(input)).status).toBe(403);
  });

  it('links only explicit compatible protocols and keeps repeated automatic runs stable',async()=>{
   grants.push('returns.logistics');let d=await start(1);d=(await post(`/${d.id}/items`,item(d.version,1))).body;
   await migrationFixture([{note:'Recebimento '+d.protocol}]);
   await automaticallyReconcileReturnLegacy();const version=(await get(`/${d.id}`)).body.version;
   await automaticallyReconcileReturnLegacy();expect((await get(`/${d.id}`)).body.version).toBe(version);
   const links=(await pool.query('SELECT case_id,author_name FROM return_legacy_links')).rows;expect(links).toEqual([{case_id:d.id,author_name:'Conciliação automática do CRM'}]);
   expect((await pool.query('SELECT count(*)::int AS n FROM return_legacy_migration_reviews')).rows[0].n).toBe(1);expect((await get(`/${d.id}`)).body.items).toHaveLength(1);expect((await get(`/${d.id}`)).body.execution.credits).toHaveLength(0);
  });

  it('leaves only genuine review groups to logistics and keeps later financial records waiting automatically',async()=>{
   grants.push('returns.logistics');await migrationFixture([{quantity:0,cents:0,sku:'TESTE-A',model:'TELAS RECUSADAS',note:'Peças em Análise Do Técnico',refused:2},{quantity:0,cents:0,sku:'TESTE-B',model:'TELAS RECUSADAS',note:'Peças em Análise Do Técnico',refused:3},{document:'DEF - CL-TESTE 46370USED',date:'2026-12-02',quantity:0,cents:10000,sku:'USED',model:'坏品抵账表'}]);
   expect((await post('/transition/reconcile',{requestId:crypto.randomUUID(),revision:'wrong'})).status).toBe(409);
   expect((await pool.query('SELECT count(*)::int AS n FROM return_legacy_migration_runs')).rows[0].n).toBe(0);
   expect((await post('/transition/reconcile',{requestId:crypto.randomUUID(),revision:'revision-migration'})).status).toBe(200);
   let page=(await get('/transition')).body;expect(page.reconciliation.counts).toMatchObject({needsReview:2,waitingFinance:1});expect(page.reviewQueue.total).toBe(1);const group=page.reviewQueue.groups[0];expect(group.rowCount).toBe(2);expect(group.reasonCodes).toContain('technical_pending');const searched=(await get('/transition?search=TESTE-A')).body;expect(searched.reviewQueue.groups[0].rowCount).toBe(2);expect(searched.reviewQueue.groups[0].hash).toBe(group.hash);const selected=(await get('/transition?search=TESTE-A&pending=true&group='+encodeURIComponent(group.key))).body;expect(selected.items).toHaveLength(2);
   const input={requestId:crypto.randomUUID(),revision:'revision-migration',groupKey:group.key,hash:group.hash,caseId:null,reason:'Conferência documental e resultado anterior localizados',evidenceReference:'DOCUMENTO-TESTE-123'};
   expect((await post('/transition/review-group',{...input,hash:'0'.repeat(32)})).status).toBe(409);
   expect((await request(app).post('/api/returns/transition/review-group').set('Authorization','Bearer technician').send(input)).status).toBe(403);
   const saved=await post('/transition/review-group',input);expect(saved.status,saved.body.message).toBe(200);expect((await post('/transition/review-group',input)).body).toEqual(saved.body);
   page=(await get('/transition')).body;expect(page.reviewQueue.total).toBe(0);expect(page.reconciliation.counts).toMatchObject({needsReview:0,waitingFinance:1,manuallyReviewed:2});
   expect((await pool.query('SELECT count(*)::int AS n FROM return_legacy_exclusions')).rows[0].n).toBe(2);expect((await pool.query('SELECT count(*)::int AS n FROM return_credits')).rows[0].n).toBe(0);
  });

  it('rechecks changed financial evidence and preserves previous migration decisions for audit',async()=>{
   grants.push('returns.logistics');await migrationFixture([{}, {document:'DEF - CL-TESTE 46300USED',sku:'USED',model:'坏品抵账表',quantity:0,cents:5000}],[{amount:'50.00',number:'PAY50'}]);
   await automaticallyReconcileReturnLegacy();expect((await get('/transition')).body.reconciliation.counts.needsReview).toBe(0);
   await pool.query('UPDATE customer_credit_payment_entries SET amount=49');await automaticallyReconcileReturnLegacy();expect((await get('/transition')).body.reconciliation.counts.needsReview).toBe(1);expect((await pool.query('SELECT amount::text FROM customer_credit_payment_entries')).rows[0].amount).toBe('49');
   await pool.query('UPDATE customer_credit_payment_entries SET amount=50');await automaticallyReconcileReturnLegacy();expect((await get('/transition')).body.reconciliation.counts.needsReview).toBe(0);
   expect((await pool.query('SELECT count(*)::int AS n FROM return_legacy_migration_reviews WHERE active')).rows[0].n).toBe(2);expect((await pool.query('SELECT count(*)::int AS n FROM return_legacy_migration_reviews WHERE NOT active')).rows[0].n).toBeGreaterThan(0);
   expect((await pool.query('SELECT count(*)::int AS n FROM return_credits')).rows[0].n).toBe(0);
  });

});
