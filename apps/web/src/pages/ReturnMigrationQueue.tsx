import {useState,type FormEvent} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import type {ReturnLegacyPage,ReturnMigrationGroup} from '@olist-crm/shared';
import {api} from '../lib/api';
import {ReturnDataTable} from './ReturnDataTable';

export function ReturnMigrationQueue({data,token,canReview,queuePage,onQueuePage,onGroup,onSaved,loading=false}:{data:ReturnLegacyPage;token:string;canReview:boolean;queuePage:number;onQueuePage:(n:number)=>void;onGroup:(key:string)=>void;onSaved:()=>void;loading?:boolean}){
 const [message,setMessage]=useState(''),[selected,setSelected]=useState<ReturnMigrationGroup|null>(null),m=data.reconciliation,c=m?.counts,q=data.reviewQueue;
 const mutation=useMutation({mutationFn:()=>api.reconcileReturnTransition(token,{requestId:crypto.randomUUID(),revision:data.revision!.sourceRevision}),retry:false,onSuccess:onSaved});
 return <section className="panel"><div className="returns-detail-heading"><h2>Migração organizada pelo CRM</h2>{canReview&&data.revision&&<button disabled={mutation.isPending} onClick={()=>mutation.mutate()}>{mutation.isPending?'Comparando documentos...':'Atualizar conciliação'}</button>}</div>
  <p>O histórico é preservado por documento. O CRM identifica linhas-modelo, compara lançamentos financeiros existentes e separa as exceções para conferência.</p>
  {c?<><ReturnDataTable label="Resultado da migração" columns={['Linhas da origem','Organizadas automaticamente','Conferidas / vinculadas pela equipe','Conferência da Isis','Aguardando arquivo financeiro','Aguardando organização']} rows={[{id:'migration',cells:[c.total,c.automatic,c.manuallyReviewed+c.linked,c.needsReview,c.waitingFinance,c.unclassified]}]}/><p>{Number(m.summary.linkedFinancialDocuments??0)} documentos financeiros identificados. Verificado em {new Date(m.verifiedAt).toLocaleString('pt-BR')}. Quantidades e valores originais continuam disponíveis nas linhas abaixo.</p></>:<p role="status">A organização automática está aguardando a primeira comparação.</p>}
  {Boolean(c?.waitingFinance)&&<p>As linhas que aguardam arquivo financeiro serão comparadas novamente quando a origem for atualizada. Elas ficam separadas da fila de conferência da Isis.</p>}
  {canReview&&q&&<><h3>Fila de conferência da Isis</h3><p>Um grupo por documento. O motivo indica o que falta comprovar; as outras linhas do histórico já estão organizadas.</p>
   <ReturnDataTable label="Documentos para a Isis conferir" columns={['Cliente','Documento','Data','Linhas com pendência','O que conferir','Ação']} empty="Nenhum grupo precisa de conferência humana nesta consulta." rows={q.groups.map(g=>({id:g.key,cells:[g.customerCode+' · '+g.customerName,g.document,g.occurredOn,g.rowCount,<ul>{g.reasons.map(r=><li key={r}>{r}</li>)}</ul>,<button onClick={()=>{setSelected(g);onGroup(g.key);}}>Conferir grupo</button>]}))}/>
   <div className="returns-pagination"><button disabled={queuePage===1} onClick={()=>onQueuePage(queuePage-1)}>Grupos anteriores</button><span>Página {queuePage} · {q.total} grupos</span><button disabled={queuePage*20>=q.total} onClick={()=>onQueuePage(queuePage+1)}>Próximos grupos</button></div>
  </>}
  {selected&&<GroupReview loading={loading} key={selected.key} token={token} data={data} group={selected} onClose={()=>{setSelected(null);onGroup('');}} onSaved={()=>{setMessage('Conferência salva para '+selected.document+'.');setSelected(null);onGroup('');onSaved();}}/>}
  {message&&<p role="status">{message}</p>}
  {mutation.isError&&<p role="alert">{mutation.error.message}</p>}
 </section>;
}

function GroupReview({group:g,data,token,onClose,onSaved,loading}:{group:ReturnMigrationGroup;data:ReturnLegacyPage;token:string;onClose:()=>void;onSaved:()=>void;loading:boolean}){
 const [requestId]=useState(()=>crypto.randomUUID()),[mode,setMode]=useState('history'),[search,setSearch]=useState(g.customerCode),qc=useQueryClient();
 const protocols=useQuery({queryKey:['return-link-protocols',search],queryFn:()=>api.returnQueue(token,{search,page:1,stage:'all',mine:'false'}),enabled:mode==='link'});
 const mutation=useMutation({mutationFn:(input:Record<string,unknown>)=>api.reviewReturnMigrationGroup(token,input),retry:false,onSuccess:onSaved,onError:()=>void qc.invalidateQueries({queryKey:['return-link-protocols']})});
 const submit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const f=new FormData(e.currentTarget),caseId=mode==='link'?String(f.get('caseId')??''):null,protocol=protocols.data?.items.find(c=>c.id===caseId);mutation.mutate({requestId,revision:data.revision!.sourceRevision,groupKey:g.key,hash:g.hash,caseId,caseVersion:protocol?.version,reason:String(f.get('reason')??''),evidenceReference:String(f.get('evidenceReference')??'')});};
 return <form className="returns-form" aria-label="Conferir grupo da migração" onSubmit={submit}><h3>{g.document} · {g.rowCount} linha(s) para conferir</h3><p>As linhas pendentes deste grupo aparecem na tabela abaixo. A confirmação registra a conferência do histórico; movimentos de peças e créditos continuam no protocolo.</p>{loading&&<p role="status">Carregando as linhas deste grupo...</p>}<fieldset disabled={mutation.isPending||loading}>
  <label>Resultado da conferência<select value={mode} onChange={e=>setMode(e.target.value)}><option value="history">Confirmado como histórico · sem novo atendimento a abrir</option><option value="link">Vincular ao protocolo existente da mesma remessa</option></select></label>
  {mode==='link'&&<><label>Buscar protocolo ou cliente<input value={search} onChange={e=>setSearch(e.target.value)}/></label><label>Protocolo conferido<select name="caseId" required defaultValue=""><option value="">Selecione</option>{protocols.data?.items.map(c=><option key={c.id} value={c.id}>{c.protocol} · {c.customer.code} · {c.customer.name}</option>)}</select></label>{protocols.isError&&<p role="alert">{protocols.error.message}</p>}</>}
  <label>Como a pendência foi esclarecida<textarea name="reason" required minLength={10} maxLength={3500}/></label><label>Documento, teste ou referência da conferência<input name="evidenceReference" required minLength={3} maxLength={250}/></label>
  <div className="returns-actions"><button className="button primary" type="submit">Confirmar conferência do grupo</button><button type="button" onClick={onClose}>Fechar conferência</button></div>
 </fieldset>{mutation.isError&&<p role="alert">{mutation.error.message} Atualize a fila para conferir o resultado antes de repetir.</p>}</form>;
}
