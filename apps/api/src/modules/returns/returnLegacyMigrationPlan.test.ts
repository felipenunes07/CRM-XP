import {describe,it,expect} from 'vitest';
import {planReturnLegacyMigration,type MigrationSourceRow,type MigrationPayment,type MigrationCase} from './returnLegacyMigrationPlan.js';
const row=(extra:Partial<MigrationSourceRow>={}):MigrationSourceRow=>({id:'row',fingerprint:'fingerprint',occurrence:1,document:'DEF - CL1 46300',customer_code:'CL1',customer_name:'Cliente',occurred_on:'2026-10-05',sku:'SKU1',description:'Tela',signed_quantity:'-2',amount_cents:'-10000',raw_payload:{K:null,L:null},...extra});
const payment=(extra:Partial<MigrationPayment>={}):MigrationPayment=>({id:'payment',snapshot_id:'snapshot',customer_id:'customer',customer_code:'CL1',payment_key:'CL1|2026-10-05|123|100.00|TROCAS',payment_number:'123',payment_date:'2026-10-05',amount:'100.00',payment_type:'TROCAS',...extra});
const used=(extra:Partial<MigrationSourceRow>={})=>row({id:'used',fingerprint:'used',document:'DEF - CL1 46300USED',sku:'USED',description:'坏品抵账表',signed_quantity:'0',amount_cents:'10000',...extra});
const native:MigrationCase={id:'case',protocol:'TR-000003',customer_code:'CL1',version:1,received_quantity:2,items:[{sku:'SKU1',quantity:2}]};
const plan=(rows:MigrationSourceRow[],payments:MigrationPayment[]=[],cases:MigrationCase[]=[],through='2026-11-30')=>planReturnLegacyMigration(rows,payments,cases,through);
describe('automatic documentary migration',()=>{
 it('keeps a newly outstanding document pending without reopening the balanced older history',()=>{
  const fresh=row({id:'fresh',fingerprint:'fresh',document:'DEF - CL1 46358',occurred_on:'2026-12-02'}),older=[row(),used()];
  const waiting=plan([...older,fresh]);expect(waiting[0]?.status).toBe('historical');expect(waiting[2]).toMatchObject({status:'waiting_finance',evidence:{sourceBalanceCents:'-10000'}});
  expect(plan([...older,fresh],[],[],'2026-12-02')[2]).toMatchObject({status:'needs_review',reasonCode:'source_balance_unsettled'});
  expect(plan([...older,fresh],[payment({payment_date:'2026-12-02'})],[],'2026-12-02')[2]?.status).toBe('financial_linked');
  expect(plan([...older,fresh],[payment({id:'p1',payment_date:'2026-12-02'}),payment({id:'p2',payment_date:'2026-12-02'})])[2]?.reasonCode).toBe('financial_reference_ambiguous');
  expect(plan([...older,fresh,used({id:'fresh-use',fingerprint:'fresh-use',document:fresh.document+'USED',occurred_on:fresh.occurred_on})])[2]?.status).toBe('historical');
 });
 it('recognizes only an empty formula template and preserves meaningful notes',()=>{
  const empty=row({document:'DEF -',customer_code:'',customer_name:'',occurred_on:'',sku:'',description:'',signed_quantity:'0',amount_cents:'0',raw_payload:{A:'DEF -  ',B:'',C:null,D:null,E:null,F:null,G:null,H:null,I:null,J:null,K:null,L:null,M:'Telas',N:'',O:0,P:0,Q:null}});
  expect(plan([empty])[0]?.status).toBe('template');expect(plan([{...empty,raw_payload:{...empty.raw_payload,K:'Mercadoria sem identificação'}}])[0]?.status).toBe('needs_review');
 });
 it('matches a unique financial document without creating credits or stock',()=>{
  const [d]=plan([row()],[payment()]);expect(d?.status).toBe('financial_linked');expect(d?.caseId).toBeNull();expect(d?.evidence.payment).toMatchObject({number:'123',amount:'100.00'});expect(d?.evidence.signedQuantity).toBe('-2');
 });
 it('does not count a USED adjustment as a returned piece',()=>{const [d]=plan([used()],[payment()]);expect(d?.status).toBe('financial_linked');expect(d?.evidence.signedQuantity).toBe('0');});
 it('retains refusal counts and sends an explicit technical pending result to the reviewer',()=>{
  const refused=row({sku:'0',description:'TELAS RECUSADAS',signed_quantity:'0',amount_cents:'0',raw_payload:{K:'Fora de Garantia',L:2}});
  expect(plan([refused])[0]).toMatchObject({status:'historical',evidence:{refusedQuantity:2}});expect(plan([{...refused,raw_payload:{K:'Peças em Análise Do Técnico',L:2}}])[0]?.reasonCode).toBe('technical_pending');
 });
 it('keeps duplicate source occurrences but never chooses between duplicate financial entries',()=>{
  const rs=[used(),used({id:'row2',occurrence:2})],ps=[payment({id:'p1'}),payment({id:'p2'})];
  const decisions=plan(rs,ps);expect(decisions).toHaveLength(2);expect(decisions.every(d=>d.status==='needs_review')).toBe(true);expect(decisions.map(d=>d.occurrence)).toEqual([1,2]);
 });
 it('links complementary ledger sides but rejects one payment reused by different origins',()=>{
  const both=plan([row(),used()],[payment()]);expect(both.every(d=>d.status==='financial_linked')).toBe(true);
  const ambiguous=plan([row(),row({id:'other',fingerprint:'other',document:'OUTRA ORIGEM'})],[payment()]);expect(ambiguous.every(d=>!d.evidence.payment)).toBe(true);
 });
 it('requires cents to match and lets a future source wait for the financial refresh',()=>{
  expect(plan([used()],[payment({amount:'99.99'})])[0]?.reasonCode).toBe('financial_counterpart_missing');
  expect(plan([used({occurred_on:'2026-12-02'})])[0]?.status).toBe('waiting_finance');
  expect(plan([used({occurred_on:'2026-12-02'})],[payment({payment_date:'2026-12-02'})])[0]?.status).toBe('financial_linked');
 });
 it('never infers a protocol from customer, date and SKU alone',()=>{expect(plan([row()],[],[native])[0]?.caseId).toBeNull();});
 it('requires an explicit protocol and exact client and quantities',()=>{
  const explicit=row({raw_payload:{K:'Recebimento TR-000003'}});expect(plan([explicit],[],[native])[0]).toMatchObject({status:'protocol_linked',caseId:'case'});
  expect(plan([explicit],[],[{...native,customer_code:'CL2'}])[0]?.reasonCode).toBe('protocol_reference_conflict');
  expect(plan([explicit],[],[{...native,received_quantity:3}])[0]?.reasonCode).toBe('protocol_reference_conflict');
  expect(plan([explicit],[],[{...native,items:[]}])[0]?.reasonCode).toBe('protocol_reference_conflict');
 });
 it('validates an original source reversal without asserting a new inventory entry',()=>{
  const rs=[row(),row({id:'reverse',fingerprint:'reverse',signed_quantity:'1',amount_cents:'5000'})];expect(plan(rs)[1]?.reasonCode).toBe('source_reversal');
  expect(plan([rs[0]!,{...rs[1]!,amount_cents:'5100'}])[1]).toMatchObject({status:'historical',reasonCode:'historical_signed_entry',caseId:null});
 });
 it('keeps the semantic decision stable when only import IDs and protocol version counters change',()=>{
  const a=plan([row()],[payment()])[0]!,b=plan([row({id:'another-row'})],[payment({id:'new-payment',snapshot_id:'new-snapshot'})])[0]!;expect(a.hash).toBe(b.hash);
  const explicit=row({raw_payload:{K:'TR-000003'}});expect(plan([explicit],[],[native])[0]?.hash).toBe(plan([explicit],[],[{...native,version:99}])[0]?.hash);
  expect(plan([row()],[payment({amount:'100'})])[0]?.hash).toBe(a.hash);
 });
 it('recognizes a battery offset only when the same battery account balances exactly',()=>{
  const battery=row({sku:'B-0001',signed_quantity:'-1',amount_cents:'-5900',raw_payload:{M:'Baterias'}}),offset=row({id:'offset',fingerprint:'offset',sku:'Baterias',description:'Crédito Bateria',signed_quantity:'0',amount_cents:'5900',raw_payload:{M:'Baterias'}});
  expect(plan([battery,offset])[1]).toMatchObject({status:'historical',reasonCode:'battery_ledger_offset',evidence:{signedQuantity:'0',batteryLedger:{amountCents:'0'}}});
  expect(plan([battery,{...offset,amount_cents:'6000'}])[1]?.reasonCode).toBe('battery_balance_unconfirmed');
  expect(plan([battery,{...offset,customer_code:'CL2'}])[1]?.status).toBe('needs_review');
 });
 it('skips undated financial evidence and waits when no financial source exists',()=>{
  expect(plan([used()],[payment({payment_date:null as unknown as string})])[0]?.status).toBe('needs_review');
  expect(planReturnLegacyMigration([used()],[],[],null)[0]?.status).toBe('waiting_finance');
 });
});
