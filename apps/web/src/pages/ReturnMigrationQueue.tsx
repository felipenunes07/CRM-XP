import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import type {ReturnLegacyPage,ReturnMigrationGroup} from '@olist-crm/shared';
import {api} from '../lib/api';
import {ReturnDataTable} from './ReturnDataTable';
const shortReason:Record<string,string>={technical_pending:'Resultado do teste',financial_counterpart_missing:'Crédito sem comprovante',zero_row_unidentified:'Identificação da linha',source_balance_unsettled:'Acerto em aberto',source_identity_missing:'Identificação',source_value_invalid:'Quantidade ou valor',financial_reference_ambiguous:'Crédito com mais de um vínculo',battery_balance_unconfirmed:'Saldo de baterias',protocol_reference_conflict:'Protocolo divergente',protocol_source_changed:'Vínculo alterado',item_identity_missing:'Identificação da peça',financial_row_unknown:'Lançamento financeiro',credit_use_reversal:'Estorno de crédito'};
const number=(n:number)=>n.toLocaleString('pt-BR');
export function ReturnMigrationQueue({data,token,canReview,queuePage,onQueuePage,onGroup,onSaved,loading=false}:{data:ReturnLegacyPage;token:string;canReview:boolean;queuePage:number;onQueuePage:(n:number)=>void;onGroup:(key:string)=>void;onSaved:()=>void;loading?:boolean}){
 const [message,setMessage]=useState(''),[selected,setSelected]=useState<ReturnMigrationGroup|null>(null),m=data.reconciliation,c=m?.counts,q=data.reviewQueue;
 const back=()=>{setSelected(null);onGroup('');};
 if(!canReview)return null;
 return <section className="panel returns-migration"><div className="returns-detail-heading"><h2>{selected?'Conferir documento':'Conferências da Isis'}</h2>{selected&&<button className="button" onClick={back}>Voltar à fila</button>}</div>
  {selected?<GroupReview loading={loading} key={selected.key} token={token} data={data} group={selected} onSaved={()=>{setMessage('Conferência salva para '+selected.document+'.');back();onSaved();}}/>:<>
   {c&&<dl className="returns-migration-counts" aria-label="Resumo das conferências"><div><dt>Para conferir</dt><dd>{number(q?.total??0)} <small>documentos</small></dd></div><div><dt>Em espera automática</dt><dd>{number(c.waitingFinance+c.unclassified)} <small>linhas</small></dd></div><div><dt>Organizadas</dt><dd>{number(c.automatic+c.linked+c.manuallyReviewed)} <small>linhas</small></dd></div></dl>}
   {!c&&<p role="status">Comparando registros...</p>}
   {q&&<><ReturnDataTable label="Pendências para conferir" columns={['Cliente','Documento','Pendência','']} empty="Tudo conferido nesta consulta." rows={q.groups.map(g=>({id:g.key,cells:[<><strong>{g.customerCode}</strong><small className="returns-migration-secondary">{g.customerName}</small></>,<>{g.document}<small className="returns-migration-secondary">{g.occurredOn.split('-').reverse().join('/')} · {g.rowCount} {g.rowCount===1?'linha':'linhas'}</small></>,<details className="returns-migration-reason"><summary>{[...new Set((g.reasonCodes??[]).map(code=>shortReason[code]??'Conferir dados'))].join(' · ')||'Conferir dados'}</summary>{g.reasons.map(r=><p key={r}>{r}</p>)}</details>,<button onClick={()=>{setSelected(g);onGroup(g.key);}}>Conferir</button>]}))}/>
   {q.total>20&&<div className="returns-pagination"><button className="button" disabled={queuePage===1} onClick={()=>onQueuePage(queuePage-1)}>Anterior</button><span>{queuePage} de {Math.ceil(q.total/20)}</span><button className="button" disabled={queuePage*20>=q.total} onClick={()=>onQueuePage(queuePage+1)}>Próxima</button></div>}</>}
  </>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
function GroupReview({group:g,data,token,onSaved,loading}:{group:ReturnMigrationGroup;data:ReturnLegacyPage;token:string;onSaved:()=>void;loading:boolean}){
 const form=useRef<HTMLFormElement>(null);useEffect(()=>{form.current?.closest('section')?.scrollIntoView({block:'start'});form.current?.focus({preventScroll:true});},[]);
 const [requestId]=useState(()=>crypto.randomUUID()),[mode,setMode]=useState('history'),[search,setSearch]=useState(g.customerCode),qc=useQueryClient();
 const protocols=useQuery({queryKey:['return-link-protocols',search],queryFn:()=>api.returnQueue(token,{search,page:1,stage:'all',mine:'false'}),enabled:mode==='link'});
 const mutation=useMutation({mutationFn:(input:Record<string,unknown>)=>api.reviewReturnMigrationGroup(token,input),retry:false,onSuccess:onSaved,onError:()=>void qc.invalidateQueries({queryKey:['return-link-protocols']})});
 const submit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const f=new FormData(e.currentTarget),caseId=mode==='link'?String(f.get('caseId')??''):null,protocol=protocols.data?.items.find(c=>c.id===caseId);mutation.mutate({requestId,revision:data.revision!.sourceRevision,groupKey:g.key,hash:g.hash,caseId,caseVersion:protocol?.version,reason:String(f.get('reason')??''),evidenceReference:String(f.get('evidenceReference')??'')});};
 return <form ref={form} tabIndex={-1} className="returns-form" aria-label="Conferir grupo da migração" onSubmit={submit}><h3>{g.customerCode} · {g.customerName}</h3><p>{g.document} · {g.rowCount} {g.rowCount===1?'linha':'linhas'}</p><details className="returns-migration-reason"><summary>Ver motivo</summary>{g.reasons.map(reason=><p key={reason}>{reason}</p>)}</details>{loading&&<p role="status">Carregando linhas...</p>}<fieldset disabled={mutation.isPending||loading}>
  <label>Resultado<select value={mode} onChange={e=>setMode(e.target.value)}><option value="history">Histórico conferido</option><option value="link">Vincular a um protocolo</option></select></label>
  {mode==='link'&&<><label>Buscar protocolo ou cliente<input value={search} onChange={e=>setSearch(e.target.value)}/></label><label>Protocolo<select name="caseId" required defaultValue=""><option value="">Selecione</option>{protocols.data?.items.map(c=><option key={c.id} value={c.id}>{c.protocol} · {c.customer.code} · {c.customer.name}</option>)}</select></label>{protocols.isError&&<p role="alert">{protocols.error.message}</p>}</>}
  <label>Conclusão<textarea name="reason" required minLength={10} maxLength={3500}/></label><label>Comprovante ou referência<input name="evidenceReference" required minLength={3} maxLength={250}/></label>
  <button className="button primary" type="submit">{mutation.isPending?'Salvando...':'Salvar conferência'}</button>
 </fieldset>{mutation.isError&&<p role="alert">{mutation.error.message}</p>}</form>;
}
