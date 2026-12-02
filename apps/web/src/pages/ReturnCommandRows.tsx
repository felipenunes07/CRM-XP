import {createContext,useContext,useRef,useState,type ReactNode} from 'react';
import type {ReturnDetail} from '@olist-crm/shared';
import {api} from '../lib/api';
import {useAuth} from '../hooks/useAuth';

type Values=Record<string,string>;
type Input=Record<string,unknown>;
type Row={id:string;values:Values;pending?:Input;error?:string;saved?:boolean;summary?:string[]};
const DraftContext=createContext<Values>({});
export const useReturnRowDraft=()=>useContext(DraftContext);
const blank=():Row=>({id:crypto.randomUUID(),values:{}});

/** Independent facts are saved in order. A lost reply replays the same command, never a new fact. */
export function ReturnCommandRows({detail,token,operation,title,execute,onSaved,onClose,children,multiple=true}:{
 detail:ReturnDetail;token:string;operation:string;title:string;
 execute:(input:Input)=>Promise<ReturnDetail>;onSaved:(d:ReturnDetail)=>void;onClose:()=>void;multiple?:boolean;
 children:(props:{busy:boolean;submit:(input:Input)=>void;cancel:()=>void})=>ReactNode;
}){
 const {user}=useAuth();
 const storageKey=`returns-command-rows:${user?.id??'local'}:${detail.id}:${operation}`;
 const [rows,setRows]=useState<Row[]>(()=>{try{const raw=JSON.parse(sessionStorage.getItem(storageKey)??'null');if(Array.isArray(raw)&&raw.length)return raw.some(r=>!r.saved)?raw:[...raw,blank()];}catch{/* Start an empty local draft. */}return [blank()];});
 const [busy,setBusy]=useState<string|null>(null),[refreshing,setRefreshing]=useState(false),[storageError,setStorageError]=useState(''),lock=useRef(false),version=useRef(detail.version);version.current=Math.max(version.current,detail.version);
 const rowsRef=useRef(rows);rowsRef.current=rows;
 const update=(fn:(r:Row[])=>Row[])=>{const next=fn(rowsRef.current);try{sessionStorage.setItem(storageKey,JSON.stringify(next));setStorageError('');}catch{setStorageError('Não foi possível guardar os rascunhos neste navegador. Libere espaço antes de registrar.');return false;}rowsRef.current=next;setRows(next);return true;};
 const save=async(id:string,input?:Input)=>{
  if(lock.current)return;const row=rowsRef.current.find(r=>r.id===id);if(!row||row.saved)return;
  const command=row.pending??{...input,requestId:id,version:version.current};
  lock.current=true;
  if(!update(all=>all.map(r=>r.id===id?{...r,pending:command,error:undefined}:r))){lock.current=false;return;}
  setBusy(id);
  try{const result=await execute(command);version.current=result.version;update(all=>{const next=all.map(r=>r.id===id?{...r,pending:undefined,saved:true,error:undefined}:r);return !multiple||next.some(r=>!r.saved)?next:[...next,blank()];});onSaved(result);}
  catch(error){const status=(error as {status?:number}).status;const rejected=typeof status==='number'&&status>=400&&status<500;
   update(all=>all.map(r=>r.id===id?{...r,pending:rejected?undefined:command,error:(error instanceof Error?error.message:'Não foi possível confirmar')+(rejected?' · Confira a linha antes de salvar novamente.':' · Resposta não confirmada. Use Verificar registro; a mesma referência será consultada sem duplicar.')}:r));
  }finally{lock.current=false;setBusy(null);}
 };
 const capture=(id:string,form:HTMLFormElement)=>{
  const values:Values={},summary:string[]=[];
  for(const control of Array.from(form.elements))if(control instanceof HTMLInputElement||control instanceof HTMLSelectElement||control instanceof HTMLTextAreaElement){
   if(!control.name)continue;values[control.name]=control instanceof HTMLInputElement&&control.type==='checkbox'?(control.checked?'on':''):control.value;
   if(values[control.name])summary.push(control instanceof HTMLSelectElement?control.selectedOptions[0]?.textContent??control.value:control.value);
  }
  update(all=>all.map(r=>r.id===id?{...r,values,summary}:r));
 };
 const pending=rows.some(r=>r.pending);
 const refresh=async()=>{if(lock.current)return;lock.current=true;setRefreshing(true);try{const current=await api.returnDetail(token,detail.id);version.current=current.version;onSaved(current);}catch(error){setStorageError(error instanceof Error?error.message:'Não foi possível atualizar o protocolo');}finally{lock.current=false;setRefreshing(false);}};
 return <section className="returns-command-sheet" aria-label={`Lançamentos em linhas · ${title}`}>
  <div className="returns-actions"><h4>{title}</h4>{multiple&&<button type="button" disabled={Boolean(busy)||pending} onClick={()=>update(all=>[...all,blank()])}>Adicionar linha</button>}<button type="button" disabled={Boolean(busy)} onClick={onClose}>Fechar lançamentos</button></div>
  <p>Uma linha por modelo, documento e resultado. Use Tab para avançar e role as colunas para o lado. Salve cada linha; os rascunhos ficam neste navegador.</p>
  {storageError&&<p role="alert">{storageError}</p>}
  {rows.map((row,index)=>row.error&&<div key={row.id} className="returns-command-error" role="alert"><strong>Linha {index+1}: </strong>{row.error}<button type="button" disabled={Boolean(busy)||refreshing} onClick={()=>void refresh()}>{refreshing?'Atualizando protocolo...':'Atualizar protocolo mantendo rascunhos'}</button></div>)}
  <div className="returns-command-scroll">
   {rows.map((row,index)=><div className="returns-command-row" key={row.id} data-saved={row.saved||undefined} onSubmitCapture={e=>capture(row.id,e.target as HTMLFormElement)} onChangeCapture={e=>{const form=(e.target as HTMLElement).closest('form');if(form)capture(row.id,form);}}>
    <div className="returns-command-number">{index+1}<strong>{row.saved?'Salva':row.pending?'A confirmar':'Rascunho'}</strong></div>
    {row.saved?<div className="returns-command-saved" role="status">{row.summary?.map((v,i)=><span key={i}>{v}</span>)}<strong>Linha salva no protocolo</strong></div>:<DraftContext.Provider value={row.values}>
     <div className="returns-command-editor" hidden={Boolean(row.pending)}>{children({busy:Boolean(busy)||refreshing||Boolean(row.pending),submit:input=>void save(row.id,input),cancel:()=>update(all=>all.filter(r=>r.id!==row.id))})}</div>
     {row.pending&&<div><p>{row.summary?.join(' · ')}</p><button type="button" disabled={Boolean(busy)} onClick={()=>void save(row.id)}>Verificar registro</button></div>}
    </DraftContext.Provider>}
   </div>)}
  </div>
 </section>;
}
