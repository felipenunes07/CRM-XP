import { useDeferredValue, useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { RETURN_OUTCOME_LABELS, RETURN_STAGE_LABELS, type ReturnCustomer, type ReturnDetail, type ReturnEvent, type ReturnItem, type ReturnPerson } from "@olist-crm/shared";
import { useAuth } from "../hooks/useAuth";
import { usePermissions } from "../hooks/usePermissions";
import { api } from "../lib/api";
import "./ReturnsPage.css";
import {ArrowLeft,ArrowRight,Plus,PackageOpen,ClipboardCheck,Truck,Search,MoreHorizontal} from 'lucide-react';
import {RETURN_SECTIONS,type ReturnSection as ReturnStep,type ReturnWorkArea} from '@olist-crm/shared';
import {CaseShipment,ShipmentWorkspace} from './ReturnShipments';
import {ReturnWorksheet} from './ReturnWorksheet';
import {ReturnWorkSummary,ReturnWorkCompact,orderReturnTasks} from './ReturnWorkSummary';
import { ReturnExecutionPanel,ReturnCustomerSummary } from './ReturnExecutionPanel';
import { ReturnFactoryWorkspace } from './ReturnFactoryWorkspace';
import {ReturnTransitionWorkspace,ReturnFactorySettings} from './ReturnTransitionWorkspace';
import {ReturnNativePanel} from './ReturnNativePanel';
import {ReturnAssetsWorkspace} from './ReturnAssetsWorkspace';

const localTime = (value: string) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
};
const dateLabel = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const message = (error: unknown) => error instanceof Error ? error.message : "Não foi possível salvar. Tente novamente.";
const formValue = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

export function ReturnsPage() {
  const {token}=useAuth(),{canAccess}=usePermissions(),canManage=canAccess('returns.manage'),queryClient=useQueryClient();
  const [params,setParams]=useSearchParams(),selectedId=params.get('protocolo'),view=params.get('visao')??'';
  const factoryView=view==='fabricas',transitionView=view==='transicao',settingsView=view==='regras',assetsView=view==='saldos',queueView=!view;
  const [creating,setCreating]=useState(false),[search,setSearch]=useState(''),[stage,setStage]=useState('active'),[mine,setMine]=useState(false),[factory,setFactory]=useState(''),[page,setPage]=useState(1),[filters,setFilters]=useState(false);
  const deferredSearch=useDeferredValue(search),showCase=creating||(queueView&&Boolean(selectedId)),technicalOnly=canManage&&!canAccess('returns.logistics');
  useEffect(()=>{setMine(technicalOnly);},[technicalOnly]);
  const queue=useQuery({queryKey:['returns',deferredSearch,stage,mine,page,factory],queryFn:()=>api.returnQueue(token!,{search:deferredSearch,stage,mine:String(mine),page,factory}),enabled:Boolean(token&&queueView&&!selectedId&&!creating),refetchInterval:30000});
  const lookups=useQuery({queryKey:['return-lookups'],queryFn:()=>api.returnLookups(token!),enabled:Boolean(token)});
  const detail=useQuery({queryKey:['return-detail',selectedId],queryFn:()=>api.returnDetail(token!,selectedId!),enabled:Boolean(token&&selectedId),refetchOnWindowFocus:false});
  useEffect(()=>{document.getElementById('returns-workspace')?.scrollIntoView({block:'start'});},[selectedId,creating,view]);
  const saved=(value:ReturnDetail)=>{queryClient.setQueryData(['return-detail',value.id],value);void queryClient.invalidateQueries({queryKey:['returns']});setParams({protocolo:value.id});setCreating(false);};
  const navigate=(next:string)=>{setCreating(false);setParams(next?{visao:next}:{});};
  const receive=()=>{setParams({});setCreating(true);};
  const reset=()=>{setSearch('');setStage('active');setMine(false);setFactory('');setPage(1);};
  const summary=queue.data?.summary,hasAny=summary?summary.received+summary.triage+summary.triageCompleted+summary.closed>0:false;
  return <div id="returns-workspace" className="page-stack returns-page">
    {import.meta.env.DEV&&import.meta.env.VITE_API_BASE_URL?.startsWith('http://127.0.0.1:')&&<div className="returns-training" role="note">Treinamento local · dados de teste</div>}
    <header hidden={showCase} className="returns-toolbar"><div><p className="eyebrow">Atendimento ao cliente</p><h1>Trocas</h1><p>Saiba o que fazer, quem está responsável e o que falta para concluir.</p></div>{canManage&&!creating&&<button className="button primary" onClick={receive}><Plus size={18}/>Receber troca</button>}</header>
    {!showCase&&<nav className="returns-view-tabs returns-main-nav" aria-label="Áreas de trocas"><div>{[['','Atendimentos'],['remessas','Remessas de clientes'],['fabricas','Envios à fábrica'],['saldos','Estoque e créditos']].map(([key,label])=><button key={key} aria-current={view===key?'page':undefined} onClick={()=>navigate(key!)}>{label}</button>)}</div><details className="returns-more"><summary aria-label="Mais opções de trocas"><MoreHorizontal size={18}/>Mais opções</summary><div><button onClick={e=>{navigate('transicao');e.currentTarget.closest('details')?.removeAttribute('open');}}>Histórico importado</button><button onClick={e=>{navigate('regras');e.currentTarget.closest('details')?.removeAttribute('open');}}>Regras e configurações</button></div></details></nav>}
    {showCase?<>
      <button className="returns-back" onClick={()=>{setCreating(false);setParams({});}}><ArrowLeft size={16}/>Voltar aos atendimentos</button>
      <section className="panel returns-detail returns-full-detail">{creating?<ReceiptForm token={token!} onSaved={saved} onCancel={()=>setCreating(false)}/>:<>{detail.isLoading&&<p role="status">Abrindo atendimento...</p>}{detail.isError&&<p role="alert">{message(detail.error)} <button onClick={()=>void detail.refetch()}>Tentar novamente</button></p>}{detail.data&&<ReturnDetailView key={detail.data.id} detail={detail.data} token={token!} people={lookups.data?.people??[]} canManage={canManage} onSaved={saved} onReload={()=>void detail.refetch()} onFactory={batchId=>setParams({visao:'fabricas',protocolo:detail.data!.id,busca:detail.data!.protocol,...(batchId?{envio:batchId}:{novo:'1'})})}/>}</>}</section>
    </>:view==='remessas'?<ShipmentWorkspace token={token!} people={lookups.data?.people??[]} onOpen={id=>setParams({protocolo:id})}/>:factoryView?<>{selectedId&&<button className="returns-back" onClick={()=>setParams({protocolo:selectedId})}><ArrowLeft size={16}/>Voltar ao atendimento</button>}<ReturnFactoryWorkspace token={token!} initialSearch={params.get('busca')??''} initialCreating={params.get('novo')==='1'} initialBatchId={params.get('envio')} onCase={id=>setParams({protocolo:id})}/></>:assetsView?<ReturnAssetsWorkspace token={token!} onCase={id=>setParams({protocolo:id})}/>:transitionView?<ReturnTransitionWorkspace token={token!} onCase={id=>setParams({protocolo:id})}/>:settingsView?<ReturnFactorySettings token={token!}/>:<>
      {queue.isLoading&&<p role="status">Carregando atendimentos...</p>}{queue.isError&&<p role="alert">{message(queue.error)} <button onClick={()=>void queue.refetch()}>Tentar novamente</button></p>}
      {queue.data&&!hasAny?<section className="panel returns-welcome"><div className="returns-welcome-icon"><PackageOpen size={30}/></div><p className="eyebrow">Comece por aqui</p><h2>Chegou uma troca?</h2><p>Registre o cliente e a quantidade recebida. O CRM cria o protocolo e mostra o próximo passo.</p>{canManage&&<button className="button primary" onClick={receive}>Receber a primeira troca<ArrowRight size={18}/></button>}<div className="returns-start-steps"><article><span>1</span><h3>Receba a caixa</h3><p>Identifique o cliente, conte as peças e informe onde ficaram.</p></article><article><span>2</span><h3>Encaminhe para teste</h3><p>O técnico registra os modelos e o resultado de cada grupo.</p></article><article><span>3</span><h3>Acompanhe até resolver</h3><p>Isis acompanha fábrica, crédito, reparo e entrega no mesmo atendimento.</p></article></div><div className="returns-history-shortcut"><span>Quer consultar registros antigos?</span><button onClick={()=>navigate('transicao')}>Abrir histórico importado<ArrowRight size={14}/></button></div></section>:<>
       <section className="panel returns-queue">
        <div className="returns-list-heading">
          <h2>Fila de trocas</h2>
          <div className="returns-list-tools">
            <label className="returns-search"><Search size={17}/><input aria-label="Buscar protocolo ou cliente" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Cliente ou protocolo"/></label>
            <button className="button" aria-expanded={filters} onClick={()=>setFilters(!filters)}>Filtros</button>
          </div>
        </div>
        <div className="returns-queue-views" role="group" aria-label="Acompanhar trocas">
          {[
            {label:'Em aberto',stage:'active',mine:false},
            {label:'Meus protocolos',stage:'active',mine:true},
            {label:'Com atraso',stage:'overdue',mine:false},
            {label:'Concluídos',stage:'closed',mine:false},
          ].map(filter=><button key={filter.label} className="button" aria-pressed={stage===filter.stage&&mine===filter.mine} onClick={()=>{setStage(filter.stage);setMine(filter.mine);setPage(1);}}>
            {filter.label}
          </button>)}
        </div>
        {filters&&<div className="returns-filter-bar">
          <label>Situação<select value={stage} onChange={e=>{setStage(e.target.value);setPage(1);}}><option value="active">Em aberto</option><option value="received">Aguardando teste</option><option value="triage">Em teste</option><option value="triage_completed">Em resolução</option><option value="closed">Concluídos</option><option value="overdue">Com atraso</option><option value="all">Todos</option></select></label>
          <label>Fábrica<select value={factory} onChange={e=>{setFactory(e.target.value);setPage(1);}}><option value="">Todas</option>{lookups.data?.factories?.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
          <button onClick={reset}>Limpar filtros</button>
        </div>}
        {queue.data&&queue.data.items.length>0&&<div className="returns-case-list">
          <div className="returns-case-row returns-case-columns" aria-hidden="true"><span>Cliente / protocolo</span><span>Fase</span><span>Próxima ação e responsável</span><span>Atualizado</span></div>
          {queue.data.items.map(row=><button key={row.id} className="returns-case-row" onClick={()=>setParams({protocolo:row.id})}>
            <span className="returns-case-person"><strong>{row.customer.name}</strong><small>{row.customer.code} · {row.protocol} · {row.receivedQuantity} peças</small></span>
            <span className="returns-case-phase"><strong>{row.work?.phase??RETURN_STAGE_LABELS[row.stage]}</strong>{row.overdue&&<small className="returns-overdue">Com atraso</small>}</span>
            <ReturnWorkCompact work={row.work}/>
            <span className="returns-case-updated"><small>{dateLabel(row.updatedAt)}</small><ArrowRight size={16} aria-hidden="true"/></span>
          </button>)}
        </div>}
        {queue.data?.items.length===0&&<div className="returns-empty">
          <h3>{mine&&!search&&!factory&&stage==='active'?'Nenhum protocolo em aberto com você':'Nenhuma troca com esses filtros'}</h3>
          <button className="button" onClick={reset}>{mine?'Ver fila inteira':'Limpar filtros'}</button>
        </div>}
       {queue.data&&queue.data.total>50&&<div className="returns-pagination"><button disabled={page===1} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page} · {queue.data.total} atendimentos</span><button disabled={page*50>=queue.data.total} onClick={()=>setPage(page+1)}>Próxima</button></div>}
       </section></>}
    </>}
  </div>;
}

function ReceiptForm({ token,onSaved,onCancel }: { token: string; onSaved: (value: ReturnDetail) => void; onCancel: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [search,setSearch] = useState("");
  const [selectedCustomer,setSelectedCustomer]=useState<ReturnCustomer|null>(null);
  const deferredSearch = useDeferredValue(search);
  const customers = useQuery({ queryKey: ["return-customers",deferredSearch], queryFn: () => api.returnLookups(token,deferredSearch) });
  const fetchedCustomers=customers.data?.customers??[];
  const customerOptions=selectedCustomer&&!fetchedCustomers.some(c=>c.id===selectedCustomer.id)?[selectedCustomer,...fetchedCustomers]:fetchedCustomers;
  const mutation = useMutation({ mutationFn: (data: Parameters<typeof api.createReturn>[1]) => api.createReturn(token,data), retry: false,onSuccess: onSaved });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    const declared = formValue(data,"declaredQuantity");
    mutation.mutate({ requestId,customerId: formValue(data,"customerId"),receivedAt: new Date(formValue(data,"receivedAt")).toISOString(),
      declaredQuantity: declared === "" ? null : Number(declared),receivedQuantity: Number(data.get("receivedQuantity")),volumes: Number(data.get("volumes")),location: formValue(data,"location"),notes: formValue(data,"notes") });
  };
  return <form onSubmit={submit} className="returns-form returns-receive-form"><p className="eyebrow">1 · Receber</p><h2>Qual cliente enviou as peças?</h2><p>Comece pelo cliente, quantidade e local da caixa. Os modelos serão cadastrados durante os testes.</p>
    <fieldset disabled={mutation.isPending}><div className="returns-form-grid"><label>Pesquisar cliente<input value={search} onChange={e=>{setSearch(e.target.value);setSelectedCustomer(null);}} placeholder="Nome ou código do cliente"/></label><label>Cliente<select aria-label="Cliente" name="customerId" required value={selectedCustomer?.id??''} onChange={e=>setSelectedCustomer(customerOptions.find(c=>c.id===e.target.value)??null)}><option value="">Selecione o cliente</option>{customerOptions.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label></div>
    {customers.isError&&<p role="alert">Não foi possível buscar os clientes. <button type="button" onClick={()=>void customers.refetch()}>Tentar novamente</button></p>}
    <div className="returns-form-grid"><label>Quantidade contada<input name="receivedQuantity" type="number" min="1" max="100000" placeholder="Quantas peças chegaram?" required/></label><label>Localização da caixa<input name="location" maxLength={250} placeholder="Ex.: recebimento, caixa 12" required/></label></div>
    <details className="returns-advanced"><summary>Mais detalhes do recebimento</summary><div className="returns-form-grid"><label>Recebido em<input name="receivedAt" type="datetime-local" defaultValue={localTime(new Date().toISOString())} required/></label><label>Volumes / caixas<input name="volumes" type="number" min="1" max="100000" defaultValue="1" required/></label><label>Quantidade declarada pelo cliente<input name="declaredQuantity" type="number" min="0" max="100000" placeholder="Se o cliente informou"/></label></div><label>Observações / divergência de contagem<textarea name="notes" maxLength={4000} placeholder="Condição da caixa, diferença de quantidade ou outra informação importante."/></label></details>
    <div className="returns-actions"><button type="submit" className="button primary">{mutation.isPending?'Registrando...':'Criar atendimento'}<ArrowRight size={17}/></button><button type="button" onClick={onCancel}>Cancelar</button></div><p className="returns-muted">O protocolo será gerado automaticamente. Depois, escolha o técnico e o prazo dos testes.</p></fieldset>{mutation.isError&&<p role="alert">{message(mutation.error)}</p>}
  </form>;
}

function ReturnDetailView({ detail:d,token,people,canManage,onSaved,onReload,onFactory }: { detail: ReturnDetail; token: string; people: ReturnPerson[]; canManage: boolean; onSaved: (value: ReturnDetail) => void; onReload: () => void;onFactory:(batchId?:string)=>void }) {
  const [sheetDirty,setSheetDirty]=useState(false);
  const {user}=useAuth();
  const [fileError,setFileError] = useState("");
  const [printMode,setPrintMode]=useState<'label'|'customer'>('label');
  const executionStarted=Boolean(d.execution.factoryLines.length||d.execution.resolutions.length||d.execution.receipts.length);
  const print=(mode:'label'|'customer')=>{setPrintMode(mode);requestAnimationFrame(()=>requestAnimationFrame(()=>window.print()));};
  const mutation = useMutation({ mutationFn: (run: () => Promise<ReturnDetail>) => run(),retry: false,onSuccess: result=>{onSaved(result);} });
  const apply = (run: () => Promise<ReturnDetail>) => mutation.mutate(run);
  const assignment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); const due = formValue(data,"dueAt");
    apply(() => api.assignReturn(token,d.id,{ version:d.version,assigneeId:formValue(data,"assigneeId") || null,dueAt:due ? new Date(due).toISOString() : null,nextAction:formValue(data,"nextAction"),location:formValue(data,"location"),receivedQuantity:Number(data.get("receivedQuantity")),correctionReason:formValue(data,"correctionReason") }));
  };
  const action = (type: "start_triage" | "complete_triage" | "reopen_triage") => {
    const reason = type === "reopen_triage" ? window.prompt("Qual o motivo da reabertura da triagem?") : "";
    if (reason === null || (type === "reopen_triage" && !reason.trim())) return;
    apply(() => api.returnAction(token,d.id,{ version:d.version,action:type,reason }));
  };
  const upload = async (file?: File) => {
    if (!file) return;
    setFileError("");
    if (file.size > 5242880 || !["image/jpeg","image/png","application/pdf"].includes(file.type)) { setFileError("Envie JPG, PNG ou PDF com até 5 MB.");return; }
    try {
      const base64 = await new Promise<string>((resolve,reject) => { const reader = new FileReader();reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");reader.onerror = reject;reader.readAsDataURL(file); });
      apply(() => api.attachReturnFile(token,d.id,{ version:d.version,name:file.name,contentType:file.type,contentBase64:base64 }));
    } catch { setFileError("Não foi possível ler o arquivo."); }
  };
  const download = async (fileId: string) => {
    try {
      const file = await api.returnFile(token,d.id,fileId); const bytes = Uint8Array.from(atob(file.contentBase64),char => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes],{ type:file.contentType }));const a = document.createElement("a");a.href=url;a.download=file.name;a.click();setTimeout(() => URL.revokeObjectURL(url),1000);
    } catch (error) { setFileError(message(error)); }
  };
  const {canAccess}=usePermissions();
  const technicalOnly=canManage&&!canAccess('returns.logistics');
  const canWorkTriage=canManage&&(canAccess('returns.logistics')||d.assignee?.id===user?.id);
  const tasks=orderReturnTasks(d.work?.tasks??[],user?.id??'',canAccess);
  const defaultTask=tasks.find(t=>t.target.area!=='finance'||canAccess('returns.logistics')||canAccess('returns.finance'));
  const defaultStep=defaultTask?.target.section??(d.stage==='closed'?'concluir':d.stage==='triage'?'testar':d.stage==='received'?'receber':'resolver');
  const defaultArea=defaultTask?.target.area??(technicalOnly?'technical':'customer');
  const [step,setStep]=useState<ReturnStep>(defaultStep),[area,setArea]=useState<ReturnWorkArea>(defaultArea),[showHistory,setShowHistory]=useState(false);
  useEffect(()=>{setStep(defaultStep);setArea(defaultArea);setShowHistory(false);},[d.stage]);
  const go=(target:ReturnStep,workArea?:ReturnWorkArea)=>{setShowHistory(false);setStep(target);if(workArea)setArea(workArea);};
  const afterTests=['triage_completed','closed'].includes(d.stage);
  const lastEvent=d.events[0];
  return <>
    <header className="returns-detail-heading returns-case-heading">
      <div><p className="eyebrow">{d.customer.code} · {d.work?.phase??RETURN_STAGE_LABELS[d.stage]}</p><h2>{d.customer.name}</h2><p className="returns-case-id">Protocolo <strong>{d.protocol}</strong> · {d.receivedQuantity} peças · {d.location}</p></div>
      <div className="returns-case-tools">
        <button className="button" aria-pressed={showHistory} onClick={()=>setShowHistory(!showHistory)}>{showHistory?'Voltar ao atendimento':'Histórico'}</button>
        <details className="returns-detail-options"><summary>Opções</summary><div className="returns-actions"><button onClick={()=>print('label')}>Imprimir etiqueta</button><button onClick={()=>print('customer')}>Imprimir resumo do cliente</button><button onClick={onReload}>Atualizar atendimento</button></div></details>
      </div>
    </header>
    {lastEvent&&<p className="returns-last-event"><strong>Último registro</strong> · {eventLabel(lastEvent.action)} · {lastEvent.authorName} · {dateLabel(lastEvent.createdAt)}</p>}
    <ReturnWorkSummary work={d.work} current={showHistory?undefined:{section:step,area}} onOpen={target=>go(target.section,target.area)}/>
    <nav className="returns-sections" aria-label="Áreas do atendimento">{RETURN_SECTIONS.filter(s=>s.key===step||s.key===defaultStep).map(s=><button key={s.key} aria-label={'Abrir: '+s.label} aria-current={!showHistory&&step===s.key?'page':undefined} onClick={()=>go(s.key)}>{s.label}</button>)}<details className="returns-other-steps"><summary>Consultar outras etapas</summary><div>{RETURN_SECTIONS.filter(s=>s.key!==step&&s.key!==defaultStep&&(afterTests||['receber','testar'].includes(s.key))).map(s=><button key={s.key} aria-label={'Abrir: '+s.label} onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');go(s.key);}}>{s.label}</button>)}</div></details></nav>
    <div hidden={showHistory||step!=='testar'} className="returns-sheet-area">
     <div className="returns-triage-actions">{canWorkTriage&&<>
      {d.stage==='received'&&tasks.some(task=>task.id==='triage')&&<button className="button primary" disabled={mutation.isPending} onClick={()=>action('start_triage')}>Começar testes</button>}

      {d.stage==='triage_completed'&&<button disabled={mutation.isPending||executionStarted} onClick={()=>action('reopen_triage')}>Reabrir triagem</button>}
     </>}{d.stage==='received'&&!tasks.some(task=>task.id==='triage')&&<button className="button" onClick={()=>go('receber')}>Ver atribuição e prazo</button>}{afterTests&&<p>Testes concluídos. A tabela fica disponível para consulta.</p>}</div>
     {!canWorkTriage&&['received','triage'].includes(d.stage)&&<p className="returns-info">Consulta dos testes de <strong>{d.assignee?.name??'técnico a definir'}</strong>.</p>}
     <CaseShipment d={d} token={token} editable={canWorkTriage} onSaved={onSaved}/>
     <ReturnWorksheet detail={d} token={token} userId={user?.id??''} canManage={canWorkTriage} canLogistics={canAccess('returns.logistics')} onSaved={onSaved} onDirty={setSheetDirty}/>{d.stage==='triage'&&canWorkTriage&&<div className="returns-test-finish"><span>{sheetDirty?'Salve antes de finalizar.':`Ao finalizar, segue para ${d.work?.coordinator?.name??'a coordenação'}.`}</span><button className="button primary" disabled={mutation.isPending||sheetDirty||d.pendingQuantity!==0} onClick={()=>action('complete_triage')}>Finalizar testes</button></div>}
    </div>
    {!showHistory&&<div className="returns-step-content">
     {step==='receber'&&<>    <div className="returns-receipt"><p>Recebido em <strong>{dateLabel(d.receivedAt)}</strong> por {d.receiverName}</p>
      <p><strong>{d.receivedQuantity} peças contadas</strong> · declaradas: {d.declaredQuantity ?? "não informadas"} · {d.volumes} {d.volumes === 1 ? "volume" : "volumes"}</p>
      {d.declaredQuantity !== null && d.declaredQuantity !== d.receivedQuantity && <p className="returns-overdue">Divergência de contagem: conferir com o cliente.</p>}
      {d.notes && <p className="returns-notes">{d.notes}</p>}</div>
    <form key={d.version} className="returns-form" onSubmit={assignment}><h3>{afterTests?'Dados do recebimento':'Atribuir os testes'}</h3><fieldset disabled={!canManage || mutation.isPending || d.stage==='closed'}>
      <div className="returns-form-grid"><label>Responsável pela próxima ação<select name="assigneeId" defaultValue={d.assignee?.id ?? ""}><option value="">Selecione um responsável</option>{people.filter(p=>!['received','triage'].includes(d.stage)||p.canTriage!==false).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Prazo interno<input type="datetime-local" name="dueAt" defaultValue={d.dueAt ? localTime(d.dueAt) : ""} /></label></div>
      <details className="returns-advanced"><summary>Mais detalhes e correção da contagem</summary><label>Próxima ação<input name="nextAction" defaultValue={d.nextAction} maxLength={500} required /></label>
      <label>Localização atual<input name="location" defaultValue={d.location} maxLength={250} required /></label>
      <div className="returns-form-grid"><label>Quantidade contada<input name="receivedQuantity" type="number" min="1" max="100000" defaultValue={d.receivedQuantity} required readOnly={d.stage === "triage_completed"} /></label>
      <label>Motivo, se corrigir a contagem<input name="correctionReason" maxLength={2000} placeholder="A correção fica no histórico" /></label></div>
      </details>{canManage && <button type="submit" className="button">Salvar responsável e prazo</button>}
    </fieldset></form>
{d.assignee&&d.dueAt&&<button className="button primary" onClick={()=>go('testar')}>Ir para os testes<ArrowRight size={16}/></button>}</>}
     {['resolver','entregar','concluir'].includes(step)&&!afterTests&&<div className="returns-empty"><ClipboardCheck size={28}/><h3>Primeiro, conclua os testes</h3><p>Identifique as peças e registre o resultado para liberar a resolução e a entrega.</p><button className="button primary" onClick={()=>go('testar')}>Ir para os testes</button></div>}
     {afterTests&&step==='resolver'&&<><div className="returns-work-choices" role="tablist" aria-label="O que precisa ser resolvido">{[['customer','Solução para o cliente'],['factory','Fábrica'],['technical','Peças e reparos'],['finance','Créditos']].filter(([key])=>key!=='finance'||canAccess('returns.logistics')||canAccess('returns.finance')).map(([key,label])=><button key={key} role="tab" aria-selected={area===key} onClick={()=>setArea(key as ReturnWorkArea)}>{label}</button>)}</div>
       {area==='customer'&&<ReturnExecutionPanel view="customer" detail={d} token={token} onSaved={onSaved}/>}
       {area==='factory'&&<ReturnExecutionPanel view="factory" detail={d} token={token} onSaved={onSaved} onFactory={onFactory}/>}
       {area==='technical'&&<>{!technicalOnly&&<ReturnExecutionPanel view="destination" mode="movement" detail={d} token={token} onSaved={onSaved}/>}<ReturnNativePanel key="technical" scope="technical" detail={d} token={token} onSaved={onSaved}/></>}
       {area==='finance'&&<><ReturnNativePanel key="finance" scope="finance" detail={d} token={token} onSaved={onSaved}/>{canAccess('returns.finance')&&<details className="returns-advanced"><summary>Crédito da fábrica ou valor que precisa de conferência</summary><ReturnExecutionPanel view="customer" financeOnly detail={d} token={token} onSaved={onSaved}/></details>}</>}
      </>}
     {afterTests&&step==='entregar'&&<ReturnExecutionPanel view="delivery" detail={d} token={token} onSaved={onSaved}/>}
     {afterTests&&step==='concluir'&&<ReturnExecutionPanel view="destination" mode="completion" detail={d} token={token} onSaved={onSaved}/>}
    </div>}
        {mutation.isPending && <p role="status">Salvando alteração...</p>}{mutation.isError && <p role="alert">{message(mutation.error)}</p>}
{showHistory&&<div className="returns-step-content">    <section><h3>Fotos e documentos</h3><p>JPG, PNG ou PDF · até 5 MB por arquivo · até 20 anexos.</p>
      {canManage && <label>Anexar evidência<input type="file" accept="image/jpeg,image/png,application/pdf" disabled={mutation.isPending} onChange={e => { void upload(e.target.files?.[0]);e.target.value=""; }} /></label>}
      {fileError && <p role="alert">{fileError}</p>}{d.attachments.map(file => <div key={file.id} className="returns-attachment"><span>{file.name} · {file.authorName}</span><button onClick={() => void download(file.id)}>Baixar {file.name}</button></div>)}
    </section>
    <section><h3>Histórico do protocolo</h3><ol className="returns-history">{d.events.map(event => <li key={event.id}><strong>{eventLabel(event.action)}</strong><span>{event.authorName} · {dateLabel(event.createdAt)}</span><p>{eventDescription(event)}</p></li>)}</ol></section>
</div>}
    <div className="return-print-label">{printMode==='customer'?<ReturnCustomerSummary detail={d}/>:<><h1>{d.protocol}</h1><p>{d.customer.code} · {d.customer.name}</p><p>{d.receivedQuantity} peças · {d.volumes} {d.volumes === 1 ? "volume" : "volumes"}</p><p>{dateLabel(d.receivedAt)} · {d.receiverName}</p><p>Local: {d.location}</p></>}</div>
  </>;
}

function eventLabel(action: string) {
  return ({ shipment_checked:'Declaração conferida',native_inspection_assign:'Reteste atribuído',native_inspection_complete:'Reteste concluído',native_repair_assign:'Recondicionamento atribuído',native_repair_complete:'Recondicionamento concluído',repair_reassigned:'Recondicionamento reatribuído',native_stock_receive:'Peças recebidas no estoque',native_stock_issue:'Substituta separada no estoque',native_wallet_post:'Crédito lançado na carteira',native_cancellation:'Cancelamento de venda registrado',factory_dispatched:'Envio de fábrica registrado',factory_cancelled:'Registro de envio corrigido',factory_result:'Parecer da fábrica conferido',physical_receipt:'Entrada física / custódia registrada',resolution:'Atendimento ao cliente definido',credit_authorize:'Crédito autorizado',credit_post:'Lançamento financeiro confirmado',credit_reverse:'Crédito estornado / cancelado',delivery:'Retirada / despacho registrado',delivery_confirm:'Recebimento do cliente confirmado',disposition:'Destino interno encaminhado',disposition_confirm:'Destino interno concluído',notice:'Contato com o cliente registrado',review:'Revisão aberta',review_resolve:'Revisão resolvida',close:'Protocolo encerrado',reopen:'Protocolo reaberto',void_record:'Registro corrigido com histórico',received:"Recebimento registrado",assignment_updated:"Responsável / ação atualizados",start_triage:"Triagem iniciada",complete_triage:"Triagem concluída",reopen_triage:"Triagem reaberta",item_added:"Item adicionado",item_updated:"Item alterado",item_removed:"Item removido",file_attached:"Evidência anexada" } as Record<string,string>)[action] ?? 'Movimento registrado';
}

function eventDescription(event: ReturnEvent) {
  const after = event.data.after as Record<string,unknown> | undefined;
  const before = event.data.before as Record<string,unknown> | undefined;
  if (event.action.startsWith("item_")) {
    const item = after ?? before;
    if (item) return `${item.quantity} × ${item.model || "Modelo a identificar"} · ${RETURN_OUTCOME_LABELS[item.outcome as ReturnItem["outcome"]] ?? ""}${item.reason ? ` · ${item.reason}` : ""}`;
  }
  if (event.action === "assignment_updated" && after) {
    const correction = before?.receivedQuantity !== after.receivedQuantity ? ` Contagem: ${before?.receivedQuantity} → ${after.receivedQuantity}. ${after.correctionReason}` : "";
    return `${after.nextAction} · Local: ${after.location}.${correction}`;
  }
  if (event.action === "received") return `${event.data.receivedQuantity} peças · ${event.data.volumes} volumes · ${event.data.location}`;
  if (event.action === "file_attached") return String(event.data.name ?? "");
  return [event.data.reason,event.data.reference,event.data.officialReference,event.data.proof,event.data.resolution,event.data.quantity?`${event.data.quantity} peça(s)`:null].filter(value=>typeof value==='string'&&value).join(' · ');
}
