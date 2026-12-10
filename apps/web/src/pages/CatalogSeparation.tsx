import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, BellRing, CheckCheck, ClipboardList, Columns3, List, PackageOpen, RefreshCw, Search } from 'lucide-react';
import type { SeparationCard, SeparationStage } from '@olist-crm/shared';
import { api } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import { usePermissions } from '../hooks/usePermissions';
import './catalogCustomers.css';
import './catalogSeparation.css';

const lanes = [
  { key: 'new', title: 'Recebidos', icon: ClipboardList, action: 'Iniciar separação', next: 'picking', previous: null },
  { key: 'picking', title: 'Em separação', icon: PackageOpen, action: 'Finalizar', next: 'done', previous: 'new' },
  { key: 'done', title: 'Finalizados', icon: CheckCheck, action: 'Reabrir', next: 'picking', previous: null },
] as const;
const date = new Intl.DateTimeFormat('pt-BR', {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'});

function OrderCard({ card, move, pending, onDrag }: {
  card: SeparationCard; move?: (card: SeparationCard, stage: SeparationStage) => void;
  pending: boolean; onDrag: (card: SeparationCard | null) => void;
}) {
  const lane = lanes.find(entry => entry.key === card.stage)!;
  const pieces = card.items.reduce((sum, line) => sum + line.quantity, 0);
  return <article className="sep-card" aria-label={`Orçamento #${card.number}`} draggable={Boolean(move) && !pending}
    onDragStart={event => {event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',card.id);onDrag(card);}}
    onDragEnd={() => onDrag(null)}>
    <div className="sep-card-top"><strong>#{card.number}</strong><time dateTime={card.receivedAt}>{date.format(new Date(card.receivedAt))}</time></div>
    <h4>{card.customer}</h4>
    {card.requestedDate && <span className="sep-urgent"><BellRing size={13} /> Urgente · envio {card.requestedDate.slice(0,5)}</span>}
    <details><summary>{pieces} {pieces === 1 ? 'peça' : 'peças'} <b>{card.total}</b></summary>
      <ul>{card.items.map((line, index) => <li key={index}><span>{line.quantity} × {line.name}</span><small>{line.unitPrice} por peça · {line.subtotal}</small></li>)}</ul>
    </details>
    {move && <div className="sep-actions">{lane.previous && <button type="button" aria-label={`Devolver orçamento #${card.number} aos recebidos`} disabled={pending} onClick={() => move(card, lane.previous!)}><ArrowLeft size={14} /> Voltar</button>}
      <button type="button" className="sep-next" disabled={pending} onClick={() => move(card,lane.next)}>{lane.action}<ArrowRight size={14} /></button></div>}
  </article>;
}

export function CatalogSeparation() {
  const { token } = useAuth();
  const { canAccess } = usePermissions();
  const queryClient = useQueryClient();
  const [search,setSearch] = useState('');
  const [term,setTerm] = useState('');
  const [urgent,setUrgent] = useState(false);
  const [list,setList] = useState(false);
  const [limit,setLimit] = useState(24);
  const [notice,setNotice] = useState('');
  const [dragged,setDragged] = useState<SeparationCard | null>(null);
  const heading = useId();
  useEffect(() => { const timer = window.setTimeout(() => {setTerm(search.trim());setLimit(24);},220); return () => window.clearTimeout(timer); }, [search]);
  const board = useQuery({queryKey:['catalog-separation',term,urgent,limit],queryFn:({signal})=>api.separationBoard(token!,term,urgent,limit,signal),
    enabled:Boolean(token),refetchInterval:10_000,retry:false});
  const mutation = useMutation({mutationFn:({card,stage}:{card:SeparationCard;stage:SeparationStage})=>api.moveSeparation(token!,card,stage),
    onSuccess:(_, {card,stage})=>setNotice(`Orçamento #${card.number} em ${lanes.find(lane=>lane.key===stage)?.title}.`),
    onSettled:()=>queryClient.invalidateQueries({queryKey:['catalog-separation']})});
  function move(card:SeparationCard, stage:SeparationStage) {setNotice('');mutation.mutate({card,stage});}
  return <section className="panel sep-panel catalog-customers-page" aria-labelledby={heading}>
    <div className="sep-heading"><div><h1 id={heading}>Kanban de separação</h1><p>Orçamentos recebidos no WhatsApp da loja. Atualiza a cada 10 segundos.</p></div>
      <button type="button" className="secondary-button" disabled={board.isFetching} onClick={()=>void board.refetch()}><RefreshCw size={15}/> Atualizar</button></div>
    <div className="sep-toolbar"><label className="catalog-search"><Search size={17}/><input type="search" aria-label="Buscar pedido" placeholder="Buscar por cliente, pedido ou produto" value={search} maxLength={120} onChange={e=>setSearch(e.target.value)}/></label>
      <button type="button" className="sep-filter" aria-pressed={urgent} onClick={()=>{setUrgent(!urgent);setLimit(24);}}><BellRing size={15}/> Só urgentes</button>
      <div className="catalog-segmented" aria-label="Visualização"><button type="button" aria-pressed={!list} onClick={()=>setList(false)}><Columns3 size={15}/> Quadro</button><button type="button" aria-pressed={list} onClick={()=>setList(true)}><List size={15}/> Lista</button></div></div>
    {board.isLoading && <p role="status">Carregando pedidos…</p>}
    {board.error && <p role="alert" className="catalog-error">Falha ao atualizar o quadro. Use Atualizar para tentar novamente.</p>}
    {mutation.error && <p role="alert" className="catalog-error">{mutation.error.message}</p>}
    {notice && <p role="status" className="catalog-saved">{notice}</p>}
    {board.data && <div className={`sep-board${list?' sep-list':''}`}>{lanes.map(lane=>{
      const cards = board.data.cards.filter(card=>card.stage===lane.key);
      return <section key={lane.key} className={`sep-lane sep-${lane.key}`} aria-label={lane.title}
        data-droppable={Boolean(dragged && dragged.stage !== lane.key)}
        onDragOver={event => { if (dragged && dragged.stage !== lane.key) event.preventDefault(); }}
        onDrop={event => { event.preventDefault(); if (dragged && dragged.stage !== lane.key) move(dragged,lane.key); setDragged(null); }}>
        <h3><lane.icon size={17}/>{lane.title}<span>{board.data.counts[lane.key]}</span></h3>
        {cards.map(card=><OrderCard key={card.id} card={card} onDrag={setDragged} pending={mutation.isPending} move={canAccess('catalog.separation.manage')?move:undefined}/>)}
        {!cards.length && <p className="sep-empty">{term || urgent ? 'Nenhum pedido com esses filtros.' : 'Nenhum pedido nesta etapa.'}</p>}
        {board.data.counts[lane.key]>cards.length && <button type="button" className="secondary-button" onClick={()=>setLimit(limit+24)}>Mostrar mais</button>}
      </section>;
    })}</div>}
  </section>;
}
