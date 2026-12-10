import {useReturnDeadlines} from './ReturnShipments';
import {returnDeadline} from '@olist-crm/shared';
import {ReturnDataTable} from './ReturnDataTable';
import { useState,type FormEvent } from 'react';
import { useQuery,useMutation,useQueryClient } from '@tanstack/react-query';
import type { ReturnFactoryBatch,ReturnBatchInput } from '@olist-crm/shared';
import { api } from '../lib/api';
import { usePermissions } from '../hooks/usePermissions';
const now=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const date=(s:string|null)=>s?new Date(s).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'Em formação';
function FactoryDates({token,manufacturer,prior}:{token:string;manufacturer:string;prior?:string}){
 const rules=useReturnDeadlines(token);
 const [sent,setSent]=useState(now),[manual,setManual]=useState<string|null>(null);
 const suggested=sent&&manufacturer.trim().toUpperCase()==='VV'&&rules.data?returnDeadline(sent,rules.data.vvDays,rules.data.weekdays)+'T23:59':prior?new Date(new Date(prior).getTime()-new Date(prior).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
 return <><label><span>{prior?'Data da saída física':'Data da saída'}</span><input name="sentAt" type="datetime-local" required value={sent} onChange={e=>setSent(e.target.value)}/></label><label><span>Prazo interno de retorno</span><input name="dueAt" type="datetime-local" required value={manual??suggested} onChange={e=>setManual(e.target.value)}/></label></>;
}
function factoryStatus(b:ReturnFactoryBatch){
 if(b.voidedAt)return 'Registro corrigido';
 if(!b.sentAt)return 'Na XP · em formação';
 const remaining=b.lines.reduce((n,l)=>n+l.quantity-l.decidedQuantity,0);
 if(!remaining)return 'Parecer concluído';
 const days=Math.max(0,Math.floor((Date.now()-Date.parse(b.sentAt))/86400000));
 return remaining+' aguardando parecer · '+days+' dia(s) desde a saída'+(Date.parse(b.dueAt)<Date.now()?' · Em atraso':'');
}
function DraftFactoryEditor({batch:b,token,onSaved}:{batch:ReturnFactoryBatch;token:string;onSaved:()=>void}){
 const [search,setSearch]=useState(b.manufacturer),[editing,setEditing]=useState(false);
 const [quantities,setQuantities]=useState<Record<string,number>>(()=>Object.fromEntries(b.lines.map(l=>[l.itemId,l.quantity])));
 const available=useQuery({queryKey:['return-factory-available',search],queryFn:()=>api.returnFactoryAvailable(token,search)});
 const merged=Array.from(new Map([...b.lines,...(available.data??[])].map(l=>[l.itemId,l])).values());
 const mutation=useMutation({mutationFn:async({action,data}:{action:'lines'|'send';data:Record<string,unknown>})=>action==='lines'?api.replaceReturnFactoryLines(token,b.id,data):api.sendReturnFactory(token,b.id,data),onSuccess:onSaved,retry:false});
 const cases=Array.from(new Map(b.lines.map(l=>[l.caseId,{id:l.caseId,version:l.version}])).values());
 return <section className="returns-form"><h3>Conferência do lote em formação</h3><button onClick={()=>setEditing(!editing)}>Adicionar ou retirar itens do lote</button>
  {editing&&<><label>Buscar itens disponíveis<input value={search} onChange={e=>setSearch(e.target.value)}/></label><ReturnDataTable label="Conferir quantidades do lote" columns={['Protocolo','Cliente','Modelo','Quantidade no lote']} rows={merged.map(l=>({id:l.itemId,cells:[l.protocol,l.customerCode,l.model,<input aria-label={'Quantidade '+l.protocol+' '+l.model} type="number" min="0" value={quantities[l.itemId]??0} onChange={e=>setQuantities({...quantities,[l.itemId]:Number(e.target.value)})}/>]}))}/><button disabled={mutation.isPending} onClick={()=>{
   const lines=merged.filter(l=>(quantities[l.itemId]??0)>0).map(l=>({caseId:l.caseId,itemId:l.itemId,quantity:quantities[l.itemId]!,version:l.version}));
   const versions=Array.from(new Map([...cases,...lines.map(l=>({id:l.caseId,version:l.version}))].map(c=>[c.id,c])).values());
   mutation.mutate({action:'lines',data:{requestId:crypto.randomUUID(),version:b.version,cases:versions,lines}});
  }}>Salvar composição do lote</button></>}
  <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);mutation.mutate({action:'send',data:{requestId:crypto.randomUUID(),version:b.version,cases,sentAt:new Date(String(f.get('sentAt'))).toISOString(),dueAt:new Date(String(f.get('dueAt'))).toISOString(),reference:String(f.get('reference')),carrier:String(f.get('carrier')),fromLocation:b.fromLocation}});}}><FactoryDates token={token} manufacturer={b.manufacturer} prior={b.dueAt}/><label>Comprovante da saída<input name="reference" defaultValue={b.reference} required/></label><label>Transportadora / entregue por<input name="carrier" defaultValue={b.carrier} required/></label><button className="button primary" disabled={mutation.isPending}>Confirmar saída física do lote</button></form>
  {available.isError&&<p role="alert">Não foi possível consultar os itens disponíveis.</p>}{mutation.isError&&<p role="alert">{mutation.error.message}</p>}
 </section>;
}
export function ReturnFactoryWorkspace({token,onCase,initialSearch='',initialCreating=false,initialBatchId=null}:{token:string;onCase:(id:string)=>void;initialSearch?:string;initialCreating?:boolean;initialBatchId?:string|null}){
 const {canAccess}=usePermissions();const manage=canAccess('returns.logistics');const queryClient=useQueryClient();
 const [creating,setCreating]=useState(initialCreating),[selected,setSelected]=useState<string|null>(initialBatchId),[search,setSearch]=useState('');
 const [page,setPage]=useState(1);
 const batches=useQuery({queryKey:['return-factories',search,page],queryFn:()=>api.returnFactoryBatches(token,search,page)});
 const selectedBatch=useQuery({queryKey:['return-factories','detail',selected],queryFn:()=>api.returnFactoryBatch(token,selected!),enabled:Boolean(selected)});const batch=selectedBatch.data??batches.data?.items.find(b=>b.id===selected);
 const cancel=useMutation({mutationFn:(b:ReturnFactoryBatch)=>{
  const reason=window.prompt('Motivo da correção do registro de envio. Use somente se a saída foi registrada por engano ou se os movimentos já foram corrigidos com comprovantes.');
  if(!reason?.trim())throw Error('Correção cancelada');
  const cases=Array.from(new Map(b.lines.map(l=>[l.caseId,{id:l.caseId,version:l.version}])).values());
  return api.cancelReturnFactory(token,b.id,{requestId:crypto.randomUUID(),reason:reason.trim(),cases});
 },onSuccess:()=>{void queryClient.invalidateQueries({queryKey:['return-factories']});void queryClient.invalidateQueries({queryKey:['return-factory-available']});void queryClient.invalidateQueries({queryKey:['returns']});}});
 const filtered=batches.data?.items;
 const reload=()=>{void queryClient.invalidateQueries({queryKey:['return-factories']});void queryClient.invalidateQueries({queryKey:['return-factory-available']});void queryClient.invalidateQueries({queryKey:['return-detail']});void queryClient.invalidateQueries({queryKey:['returns']});};
 return <div className="returns-layout returns-factory-workspace"><section hidden={creating||Boolean(selected)} className="panel returns-queue"><div className="returns-detail-heading"><h2>Envios de fábrica</h2>{manage&&<button className="button primary" onClick={()=>setCreating(true)}>Novo envio</button>}</div><label>Buscar envio, fábrica ou cliente<input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} /></label>
  {batches.isLoading&&<p role="status">Carregando envios...</p>}{batches.isError&&<p role="alert">Não foi possível carregar os envios. <button onClick={()=>void batches.refetch()}>Tentar novamente</button></p>}
  <ReturnDataTable label="Envios por fábrica" columns={['Envio','Fábrica','Lote','Peças','Protocolos','Prazo','Situação','Documento','Abrir']} rows={(filtered??[]).map(b=>({id:b.id,cells:[b.code,b.manufacturer,b.lotReference,b.lines.reduce((n,l)=>n+l.quantity,0),new Set(b.lines.map(l=>l.caseId)).size,date(b.dueAt),factoryStatus(b),b.reference,<button aria-pressed={b.id===selected} onClick={()=>{setSelected(b.id);setCreating(false);}}>{b.code} · {b.manufacturer} · {b.lotReference}</button>]}))}/>{!filtered?.length&&!batches.isLoading&&<p>Nenhum envio encontrado.</p>}
  {batches.data&&<div className="returns-pagination"><button disabled={page===1} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page} · {batches.data.total} envios</span><button disabled={page*25>=batches.data.total} onClick={()=>setPage(page+1)}>Próxima</button></div>}
 </section><section hidden={!creating&&!selected} className="panel returns-detail">{(creating||selected)&&<button className="returns-back" onClick={()=>{setCreating(false);setSelected(null);}}>Voltar aos envios</button>}{selectedBatch.isError&&<p role="alert">Não foi possível abrir o envio.</p>}
  {creating?<FactoryForm token={token} initialSearch={initialSearch} onCancel={()=>setCreating(false)} onSaved={b=>{setSelected(b.id);setCreating(false);void queryClient.invalidateQueries({queryKey:['return-factories']});void queryClient.invalidateQueries({queryKey:['return-factory-available']});void queryClient.invalidateQueries({queryKey:['return-detail']});void queryClient.invalidateQueries({queryKey:['returns']});}}/>:batch?<><div className="returns-detail-heading"><div><p className="eyebrow">Relação de envio · {batch.voidedAt?'registro corrigido':batch.state==='assembling'?'em formação':'enviado'}</p><h2>{batch.code} · {batch.manufacturer}</h2></div><button onClick={()=>window.print()}>Imprimir relação do envio</button></div><p>{factoryStatus(batch)} · Acompanhamento: {batch.responsibleName??"A definir"}</p><p>Saída {date(batch.sentAt)} · prazo {date(batch.dueAt)}</p><p>{batch.fromLocation} → {batch.manufacturer} · {batch.carrier}</p><p>Comprovante: {batch.reference} · registrado por {batch.authorName}</p>
   <ReturnDataTable label="Composição do envio" columns={['Protocolo','Cliente','Modelo','Quantidade','Com parecer','Aguardando','Próxima ação']} rows={batch.lines.map(l=>({id:l.id,cells:[l.protocol,l.customerCode+' · '+l.customerName,l.model,l.quantity,l.decidedQuantity,l.quantity-l.decidedQuantity,<button onClick={()=>onCase(l.caseId)}>Abrir protocolo {l.protocol}</button>]}))}/>
   <p>{batch.state==='assembling'?'Confira os itens e confirme a saída física para liberar parecer e retorno.':'Para registrar parecer e retorno, abra o protocolo de origem. Após a saída, um complemento exige novo envio.'}</p>
   {manage&&!batch.voidedAt&&batch.state==='assembling'&&<DraftFactoryEditor key={batch.id+'-'+batch.version} batch={batch} token={token} onSaved={reload}/>}
   {manage&&!batch.voidedAt&&<button disabled={cancel.isPending} onClick={()=>cancel.mutate(batch)}>Corrigir registro de envio</button>}{cancel.isError&&<p role="alert">{cancel.error.message}</p>}
   <div className="return-print-label"><h1>{batch.code} · {batch.manufacturer}</h1><p>Saída: {date(batch.sentAt)} · retorno previsto: {date(batch.dueAt)}</p><p>{batch.fromLocation} → {batch.manufacturer} · {batch.carrier} · {batch.reference}</p><table><thead><tr><th>Protocolo / cliente</th><th>Modelo</th><th>Quantidade</th></tr></thead><tbody>{batch.lines.map(l=><tr key={l.id}><td>{l.protocol} · {l.customerCode} · {l.customerName}</td><td>{l.model}</td><td>{l.quantity}</td></tr>)}</tbody></table><p>Total: {batch.lines.reduce((n,l)=>n+l.quantity,0)} peças · conferido por {batch.authorName}</p><p>Entregue por: ____________________ Recebido por: ____________________</p></div>
  </>:<div className="returns-empty"><h2>Envios e retornos, por cliente</h2><p>Selecione um envio ou forme uma relação com quantidades já encaminhadas para análise de fábrica.</p></div>}
 </section></div>;
}
function FactoryForm({token,onSaved,onCancel,initialSearch=''}:{token:string;onSaved:(b:ReturnFactoryBatch)=>void;onCancel:()=>void;initialSearch?:string}){
 const [manufacturer,setManufacturer]=useState('');
 const [state,setState]=useState<'assembling'|'sent'>('assembling');
 const [requestId]=useState(()=>crypto.randomUUID()),[search,setSearch]=useState(initialSearch),[selected,setSelected]=useState<Record<string,number>>({}),[error,setError]=useState('');
 const available=useQuery({queryKey:['return-factory-available',search],queryFn:()=>api.returnFactoryAvailable(token,search)});
 const [chosen,setChosen]=useState<NonNullable<typeof available.data>>([]);
 const lookups=useQuery({queryKey:['return-lookups'],queryFn:()=>api.returnLookups(token)});
 const mutation=useMutation({mutationFn:(input:ReturnBatchInput)=>api.dispatchReturnFactory(token,input),retry:false,onSuccess:onSaved});
 const submit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();setError('');const data=new FormData(e.currentTarget);const val=(key:string)=>String(data.get(key)??'').trim();
  const lines=chosen.filter(l=>selected[l.itemId]).map(l=>({caseId:l.caseId,itemId:l.itemId,version:l.version,quantity:selected[l.itemId]!}));
  if(!lines.length){setError('Selecione pelo menos um item');return;}
  mutation.mutate({requestId,manufacturer:val('manufacturer'),sentAt:new Date(val('sentAt')).toISOString(),dueAt:new Date(val('dueAt')).toISOString(),reference:val('reference'),carrier:val('carrier'),fromLocation:val('fromLocation'),lines,state:val('state') as 'assembling'|'sent',lotReference:val('lotReference'),responsibleId:val('responsibleId')||null,...(val('mode')==='auto'?{}:{mode:val('mode') as 'batch'|'individual'})});
 };
 return <form className="returns-form" aria-label="Novo envio de fábrica" onSubmit={submit}><h2>Novo envio de fábrica</h2><fieldset className="returns-factory-context" disabled={mutation.isPending}>
  <label><span>Organização do envio</span><select name="mode" defaultValue="auto"><option value="auto">Regra padrão da fábrica</option><option value="individual">Individual por protocolo</option><option value="batch">Lote / agrupamento autorizado</option></select></label>
  <label><span>Situação</span><select aria-label="Situação" name="state" value={state} onChange={e=>setState(e.target.value as 'assembling'|'sent')}><option value="assembling">Em formação · ainda na XP</option><option value="sent">Saída física conferida</option></select></label><label><span>Identificação do lote / agrupamento</span><input name="lotReference" maxLength={250} placeholder="Obrigatória para VV"/></label><label><span>Responsável pelo encaminhamento</span><select name="responsibleId" defaultValue=""><option value="">Responsável configurado da fábrica / quem registra</option>{lookups.data?.people.filter(p=>p.canLogistics).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  <div className="returns-form-grid"><label><span>Fábrica do envio</span><input name="manufacturer" required maxLength={100} value={manufacturer} onChange={e=>setManufacturer(e.target.value)}/></label><FactoryDates token={token} manufacturer={manufacturer}/><label><span>Local de saída</span><input name="fromLocation" required maxLength={250}/></label><label><span>Transportadora / entregue por</span><input name="carrier" required={state==='sent'} maxLength={250}/></label><label><span>Comprovante único do envio</span><input name="reference" required maxLength={250}/></label></div>
  <label><span>Buscar itens por cliente ou fábrica</span><input value={search} onChange={e=>setSearch(e.target.value)}/></label>
  {available.isLoading&&<p>Carregando itens...</p>}{available.isError&&<p role="alert">Não foi possível carregar os itens. <button type="button" onClick={()=>void available.refetch()}>Tentar novamente</button></p>}
  <ReturnDataTable label="Selecionar peças para o envio" columns={['Incluir','Protocolo','Cliente','Modelo','Fábrica','Disponível','Quantidade a enviar']} rows={Array.from(new Map([...chosen,...(available.data??[])].map(l=>[l.itemId,l])).values()).map(l=>({id:l.itemId,cells:[<input aria-label={'Incluir '+l.protocol+' '+l.model} type="checkbox" checked={Boolean(selected[l.itemId])} onChange={e=>{const checked=e.target.checked;setSelected(s=>({...s,[l.itemId]:checked?l.availableQuantity:0}));setChosen(rows=>checked?[...rows.filter(r=>r.itemId!==l.itemId),l]:rows.filter(r=>r.itemId!==l.itemId));}}/>,l.protocol,l.customerCode+' · '+l.customerName,l.model,l.manufacturer,l.availableQuantity,Boolean(selected[l.itemId])?<input aria-label={'Quantidade de '+l.protocol+' · '+l.model} type="number" min={1} max={l.availableQuantity} required value={selected[l.itemId]} onChange={e=>setSelected(s=>({...s,[l.itemId]:Number(e.target.value)}))}/>:null]}))}/>
  <p>{chosen.filter(l=>selected[l.itemId]).length} item(ns) selecionado(s), inclusive de outras buscas. Cada item precisa ter a mesma fábrica informada acima.</p>
  <div className="returns-actions"><button type="submit" className="button primary">Registrar encaminhamento</button><button type="button" onClick={onCancel}>Cancelar</button></div>
 </fieldset>{error&&<p role="alert">{error}</p>}{mutation.isError&&<p role="alert">{mutation.error.message} Se outra pessoa alterou os protocolos, cancele e abra um novo formulário para conferir as quantidades atuais.</p>}</form>;
}
