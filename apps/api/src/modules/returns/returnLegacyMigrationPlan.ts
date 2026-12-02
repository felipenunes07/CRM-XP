import {createHash} from 'node:crypto';
import {isReturnCreditPaymentType} from './returnFinancialProjection.js';

export const RETURN_LEGACY_MIGRATION_RULE='documentary-history-v2';
export type MigrationStatus='template'|'historical'|'financial_linked'|'protocol_linked'|'needs_review'|'waiting_finance';
export interface MigrationSourceRow {
 id:string;fingerprint:string;occurrence:number;document:string;customer_code:string;customer_name:string;
 occurred_on:string;sku:string;description:string;signed_quantity:string|number;amount_cents:string|number;raw_payload:Record<string,unknown>;
}
export interface MigrationPayment {id:string;snapshot_id:string;customer_id:string|null;customer_code:string;payment_key:string;payment_number:string;payment_date:string;amount:string;payment_type:string}
export interface MigrationCase {id:string;protocol:string;customer_code:string;version:number;received_quantity:number;items:Array<{sku:string;quantity:number}>}
export interface MigrationDecision {rowId:string;fingerprint:string;occurrence:number;groupKey:string;status:MigrationStatus;reasonCode:string;reason:string;caseId:string|null;evidence:Record<string,unknown>;hash:string}
const normalize=(v:unknown)=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const canonicalDocument=(v:string)=>v.trim().replace(/\s+/g,' ').toUpperCase();
const absent=(v:unknown)=>v===null||v===undefined||v===''||v===0||v==='0';
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
function integerCents(v:unknown){try{return /^-?\d+$/.test(String(v))?BigInt(String(v)):null;}catch{return null;}}
function decimalCents(v:string){if(!/^-?\d+(\.\d{1,2})?$/.test(v))return null;const [whole,decimal='']=v.replace('-','').split('.');return BigInt(whole!)*100n*(v.startsWith('-')?-1n:1n)+BigInt(decimal.padEnd(2,'0'))*(v.startsWith('-')?-1n:1n);}
const groupKey=(r:MigrationSourceRow)=>JSON.stringify([normalize(r.customer_code),canonicalDocument(r.document)]);
const sourceUnits=(r:MigrationSourceRow)=>Number(r.signed_quantity);
function template(r:MigrationSourceRow){
 return normalize(r.document)==='DEF'&&![r.customer_code,r.customer_name,r.occurred_on,r.sku,r.description].some(v=>!absent(v))&&sourceUnits(r)===0&&integerCents(r.amount_cents)===0n&&Object.entries(r.raw_payload).every(([k,v])=>['A','M'].includes(k)||absent(v));
}
const usage=(r:MigrationSourceRow)=>sourceUnits(r)===0&&(normalize(r.sku)==='USED'||r.description.trim()==='坏品抵账表');
const batteryOffset=(r:MigrationSourceRow)=>sourceUnits(r)===0&&normalize(r.description)==='CREDITOBATERIA'&&normalize(r.raw_payload.M)==='BATERIAS';
const adjustment=(r:MigrationSourceRow)=>sourceUnits(r)===0&&(normalize(r.sku)==='DIF'||normalize(r.description).startsWith('DIFERENCA'));

/** Classifies documentary history. It never creates operational pieces, credit or stock. */
export function planReturnLegacyMigration(rows:MigrationSourceRow[],payments:MigrationPayment[],cases:MigrationCase[],financeThrough:string|null){
 const groups=new Map<string,MigrationSourceRow[]>(),byPayment=new Map<string,MigrationPayment[]>();
 const batteries=new Map<string,MigrationSourceRow[]>();for(const r of rows)if(normalize(r.raw_payload.M)==='BATERIAS'){const key=normalize(r.customer_code);const list=batteries.get(key);if(list)list.push(r);else batteries.set(key,[r]);}
 for(const r of rows){const key=groupKey(r);const list=groups.get(key);if(list)list.push(r);else groups.set(key,[r]);}
 // Preserve balanced documentary history, but keep newly outstanding source documents visible.
 // Balance is only accounting evidence; it never asserts a physical delivery or case closure.
 const accounts=new Map<string,Array<{key:string;date:string;amount:bigint}>>(),unsettled=new Map<string,string>();
 for(const [key,rs] of groups){const customer=normalize(rs[0]!.customer_code),amounts=rs.map(r=>integerCents(r.amount_cents));if(!customer||rs.some(r=>!validDate(r.occurred_on))||amounts.some(a=>a===null))continue;const entry={key,date:rs[0]!.occurred_on,amount:amounts.reduce<bigint>((sum,a)=>sum+a!,0n)},account=accounts.get(customer);if(account)account.push(entry);else accounts.set(customer,[entry]);}
 for(const account of accounts.values()){account.sort((a,b)=>a.date.localeCompare(b.date));let balance=0n,lastBalanced=-1;for(let i=0;i<account.length;i++){balance+=account[i]!.amount;if(balance===0n)lastBalanced=i;}if(balance!==0n)for(const entry of account.slice(lastBalanced+1))unsettled.set(entry.key,String(balance));}
 for(const p of payments){const amount=decimalCents(p.amount);if(!amount||amount<0n||!isReturnCreditPaymentType(p.payment_type)||!String(p.payment_number??'').trim()||typeof p.payment_date!=='string'||!validDate(p.payment_date.slice(0,10)))continue;const key=JSON.stringify([normalize(p.customer_code),p.payment_date.slice(0,10),String(amount)]);const list=byPayment.get(key);if(list)list.push(p);else byPayment.set(key,[p]);}
 const matches=new Map<string,MigrationPayment>(),candidates=new Map<string,MigrationPayment[]>(),reverse=new Map<string,string[]>();
 for(const [key,rs] of groups){
  if(!rs[0]?.customer_code||new Set(rs.map(r=>r.occurred_on)).size!==1)continue;
  const amounts=rs.map(r=>integerCents(r.amount_cents));if(amounts.some(v=>v===null))continue;
  const sum=amounts.reduce<bigint>((s,v)=>s+v!,0n);if(!sum||(sum>0n&&!rs.every(usage)))continue;
  const ps=byPayment.get(JSON.stringify([normalize(rs[0].customer_code),rs[0].occurred_on,String(sum<0n?-sum:sum)]))??[];candidates.set(key,ps);
  if(ps.length===1){const p=ps[0]!;matches.set(key,p);reverse.set(p.payment_key,[...(reverse.get(p.payment_key)??[]),key]);}
 }
 // An origin and its USED counter-entry may refer to one payment. Two different origins may not.
 for(const keys of reverse.values())if(keys.length>1){
  const bases=new Set(keys.map(key=>{const [customer,doc]=JSON.parse(key);return JSON.stringify([customer,String(doc).replace(/USED$/,'')]);}));
  if(bases.size!==1||keys.length>2)for(const key of keys)matches.delete(key);
 }
 const caseByProtocol=new Map(cases.map(c=>[c.protocol.toUpperCase(),c]));
 const decisions:MigrationDecision[]=[];
 for(const [key,rs] of groups){
  const p=matches.get(key),references=new Set(rs.flatMap(r=>Object.values(r.raw_payload).flatMap(v=>typeof v==='string'?(v.match(/\bTR-\d{6,}\b/gi)??[]).map(v=>v.toUpperCase()):[])));
  let target:MigrationCase|undefined,protocolIssue='';
  if(references.size){
   target=references.size===1?caseByProtocol.get([...references][0]!):undefined;
   if(!target||normalize(target.customer_code)!==normalize(rs[0]!.customer_code))protocolIssue='A referência de protocolo não identifica um único atendimento do mesmo cliente.';
   else{
    const physical=rs.filter(r=>sourceUnits(r)!==0),source=new Map<string,number>(),native=new Map<string,number>();
    for(const r of physical)source.set(normalize(r.sku),(source.get(normalize(r.sku))??0)-sourceUnits(r));
    for(const i of target.items)native.set(normalize(i.sku),(native.get(normalize(i.sku))??0)+i.quantity);
    if(!physical.length||physical.some(r=>sourceUnits(r)>=0)||rs.some(r=>Number(r.raw_payload.L)>0)||!native.size||[...source.values()].reduce((a,b)=>a+b,0)!==target.received_quantity||source.size!==native.size||[...source].some(([sku,q])=>!sku||q!==native.get(sku)))protocolIssue='O protocolo está citado, mas modelos e quantidades não comprovam a mesma remessa.';
   }
  }
  for(const r of rs){
   const quantity=sourceUnits(r),amount=integerCents(r.amount_cents),note=normalize(r.raw_payload.K),refused=Number(r.raw_payload.L??0);
   let status:MigrationStatus='historical',reasonCode='historical_ledger',reason='Registro de origem preservado como histórico, sem criar nova peça, crédito, estoque ou confirmação de entrega.';
   const evidence:Record<string,unknown>={ruleVersion:RETURN_LEGACY_MIGRATION_RULE,document:r.document,customerCode:r.customer_code,occurredOn:r.occurred_on,signedQuantity:String(r.signed_quantity),amountCents:String(r.amount_cents),refusedQuantity:Number.isFinite(refused)?refused:null};
   if(template(r)){status='template';reasonCode='empty_template';reason='Linha-modelo sem cliente, data, peça, quantidade ou valor de negócio. Fórmulas e conteúdo original foram preservados.';}
   else if(!normalize(r.customer_code)||normalize(r.customer_code)==='0'||!validDate(r.occurred_on)||!r.document.trim()) {status='needs_review';reasonCode='source_identity_missing';reason='Cliente, data ou documento da origem não permite identificar o registro com segurança.';}
   else if(!Number.isSafeInteger(quantity)||amount===null||!Number.isSafeInteger(refused)||refused<0){status='needs_review';reasonCode='source_value_invalid';reason='Quantidade ou valor da origem precisa de conferência.';}
   else if(protocolIssue){status='needs_review';reasonCode='protocol_reference_conflict';reason=protocolIssue;}
   else if(note==='PECASEMANALISEDOTECNICO'){status='needs_review';reasonCode='technical_pending';reason='A origem indica peças em análise do técnico. Conferir o resultado e o destino efetivos.';}
   else if((quantity<0&&amount!>=0n)||(quantity>0&&amount!<=0n)||amount!>BigInt(Number.MAX_SAFE_INTEGER)||amount!<BigInt(Number.MIN_SAFE_INTEGER)){status='needs_review';reasonCode='source_value_invalid';reason='Sinal ou precisão do valor não corresponde à quantidade da origem.';}
   else if(usage(r)&&amount!<0n){status='needs_review';reasonCode='credit_use_reversal';reason='Estorno de uso de crédito precisa de contrapartida financeira comprovada.';}
   else if(quantity!==0&&(!normalize(r.sku)||normalize(r.sku)==='0'||!r.description.trim())){status='needs_review';reasonCode='item_identity_missing';reason='A linha possui quantidade, mas falta identificação segura da peça.';}
   else if(quantity>0){
    const same=rs.filter(x=>normalize(x.sku)===normalize(r.sku)&&sourceUnits(x)!==0),negative=same.filter(x=>sourceUnits(x)<0),positive=same.filter(x=>sourceUnits(x)>0);
    const n=negative.reduce((s,x)=>s-sourceUnits(x),0),q=positive.reduce((s,x)=>s+sourceUnits(x),0);
    const valid=n>=q&&negative.some(x=>integerCents(x.amount_cents)!*BigInt(quantity)===amount!*BigInt(sourceUnits(x)));
    // Both signs carry the same unit price; this is a source reversal, not fresh stock.
    if(!valid){reasonCode='historical_signed_entry';reason='Quantidade positiva preservada como lançada na origem. Nenhuma nova peça ou entrada de estoque foi criada; não foi atribuído um contralançamento sem comprovação.';}
    else{reasonCode='source_reversal';reason='Contralançamento preservado da origem; não representa uma entrada nova no estoque do CRM.';}
   }
   else if(batteryOffset(r)){
    const account=batteries.get(normalize(r.customer_code))??[],total=account.reduce<bigint|null>((sum,r)=>{const value=integerCents(r.amount_cents);return sum===null||value===null?null:sum+value;},0n);
    if(total===0n&&account.some(r=>sourceUnits(r)<0)&&amount!>0n){reasonCode='battery_ledger_offset';reason='Compensação de baterias conferida no conjunto da mesma conta: valores positivos e negativos se anulam. A linha financeira tem quantidade zero e não cria peça nem crédito adicional.';evidence.batteryLedger={rowCount:account.length,amountCents:'0',scope:'customer_battery_account'};}
    else{status='needs_review';reasonCode='battery_balance_unconfirmed';reason='A compensação de baterias não fecha com os registros da mesma conta na origem.';}
   }
   else if(usage(r)&&amount!>0n&&!p){status=!financeThrough||r.occurred_on>financeThrough?'waiting_finance':'needs_review';reasonCode=status==='waiting_finance'?'finance_refresh_pending':'financial_counterpart_missing';reason=status==='waiting_finance'?'O arquivo financeiro é anterior a este lançamento. A conciliação será repetida após a atualização.':'Uso ou transferência de crédito da origem sem uma contrapartida financeira única de mesmo cliente, data e valor.';}
   else if(quantity===0&&amount!==0n&&!usage(r)&&!adjustment(r)){status='needs_review';reasonCode='financial_row_unknown';reason='Movimento financeiro sem tipo conhecido na origem; conferir a referência antes de vincular.';}
   else if(quantity===0&&amount===0n&&!usage(r)&&!(refused>0&&r.description.trim()&&note)){status='needs_review';reasonCode='zero_row_unidentified';reason='Linha sem quantidade ou valor reconhecível; conferir o que ela representa.';}
   if(status==='historical'&&quantity<0&&!p&&!target&&unsettled.has(key)){status=!financeThrough||r.occurred_on>financeThrough?'waiting_finance':'needs_review';reasonCode=status==='waiting_finance'?'finance_refresh_pending':'source_balance_unsettled';reason=status==='waiting_finance'?'Novo documento ainda com saldo em aberto na origem e posterior ao arquivo financeiro. A comparação será repetida automaticamente.':'Documento com saldo em aberto na origem, sem contrapartida financeira única. Conferir o acerto ou o atendimento correspondente.';evidence.sourceBalanceCents=unsettled.get(key);}
   if(p){evidence.payment={customerCode:p.customer_code,paymentKey:p.payment_key,number:p.payment_number,date:p.payment_date.slice(0,10),amount:p.amount,type:p.payment_type,snapshotId:p.snapshot_id};if(status==='historical'){status='financial_linked';reasonCode='financial_exact_match';reason='Documento conciliado com lançamento financeiro existente: mesmo cliente, data, valor exato e tipo de troca; correspondência única.';}}
   else if((candidates.get(key)?.length??0)>1){evidence.financialCandidates=candidates.get(key)!.map(p=>({key:p.payment_key,number:p.payment_number,amount:p.amount}));if(status==='historical'||status==='waiting_finance'){status='needs_review';reasonCode='financial_reference_ambiguous';reason='Há mais de um lançamento financeiro compatível; nenhum vínculo foi escolhido automaticamente.';}}
   if(target&&!protocolIssue&&status!=='needs_review'&&status!=='waiting_finance'&&status!=='template'){status='protocol_linked';reasonCode='explicit_protocol_match';reason='Protocolo citado na origem, cliente, SKUs e quantidades da remessa conferidos.';evidence.protocol={id:target.id,number:target.protocol,version:target.version};}
   const decision={rowId:r.id,fingerprint:r.fingerprint,occurrence:r.occurrence,groupKey:key,status,reasonCode,reason,caseId:status==='protocol_linked'?target!.id:null,evidence};
   // Snapshot IDs/version counters identify provenance but do not cause identical daily decisions to duplicate.
   const semantic={...decision,rowId:undefined,evidence:{...evidence,payment:p?{...evidence.payment as object,snapshotId:undefined,amount:String(decimalCents(p.amount))}:undefined,protocol:status==='protocol_linked'?{id:target!.id,number:target!.protocol}:undefined}};
   decisions.push({...decision,hash:createHash('sha256').update(JSON.stringify(semantic)).digest('hex')});
  }
 }
 return decisions;
}
