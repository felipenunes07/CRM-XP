import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, CalendarDays, ChevronLeft, Copy, Link2, Pencil, Plus, Ticket } from 'lucide-react';
import { catalogCampaignTables, type CatalogCampaign, type CatalogCampaignDraft, type CatalogCampaignUse } from '@olist-crm/shared';
import { api } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import { usePermissions } from '../hooks/usePermissions';
import './catalogCampaigns.css';
import { compareLiveSlots } from './compareLiveSlots';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
function tableName(value: string) { return value.endsWith('%') ? '−' + value : Number(value) > 0 ? '+' + value : value.replace('-', '−'); }
function benefit(c: CatalogCampaign) {
  return c.benefitType === 'table' && c.benefitValue && catalogCampaignTables.includes(c.benefitValue)
    ? 'Tabela ' + tableName(c.benefitValue) : 'Tabela a definir';
}
function statusLabel(c: CatalogCampaign) {
  if (c.status === 'draft') return 'Rascunho';
  if (c.status === 'paused') return 'Pausada';
  if (c.endsAt && Date.parse(c.endsAt) <= Date.now()) return 'Encerrada';
  if (c.startsAt && Date.parse(c.startsAt) > Date.now()) return 'Agendada';
  return 'Ativa';
}
function dateInput(value: string | null | undefined) {
  if (!value) return '';
  const dt = new Date(value);
  return new Date(dt.getTime() - dt.getTimezoneOffset()*60_000).toISOString().slice(0,16);
}
const dateIso = (value: string) => value ? new Date(value).toISOString() : null;

function CampaignForm({ campaign, token, onClose, onSaved }: {
  campaign?: CatalogCampaign; token: string; onClose: () => void; onSaved: (c: CatalogCampaign) => void;
}) {
  const [name,setName] = useState(campaign?.name ?? '');
  const [code,setCode] = useState(campaign?.code ?? '');
  const [customCode,setCustomCode] = useState(Boolean(campaign));
  const [table,setTable] = useState<CatalogCampaignDraft['benefitValue']>(campaign?.benefitType === 'table' ? campaign.benefitValue : null);
  const [starts,setStarts] = useState(dateInput(campaign?.startsAt)), [ends,setEnds] = useState(dateInput(campaign?.endsAt));
  const [signup,setSignup] = useState(Boolean(campaign?.signupStartsAt || campaign?.signupEndsAt));
  const [signupStarts,setSignupStarts] = useState(dateInput(campaign?.signupStartsAt)), [signupEnds,setSignupEnds] = useState(dateInput(campaign?.signupEndsAt));
  const save = useMutation({ mutationFn: (input: CatalogCampaignDraft) => api.saveCatalogCampaign(token,input,campaign), onSuccess: onSaved });
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ name, code, benefitType: table ? 'table' : null, benefitValue: table,
      startsAt: dateIso(starts), endsAt: dateIso(ends), signupStartsAt: signup ? dateIso(signupStarts) : null, signupEndsAt: signup ? dateIso(signupEnds) : null });
  }
  return <form className="panel catalog-list campaign-form" onSubmit={submit} aria-label="Configuração do rascunho">
    <div><span className="campaign-status">Rascunho</span><h2>{campaign ? 'Editar campanha' : 'Nova campanha'}</h2><p>Escolha a tabela e a validade. Você pode salvar agora e ativar depois.</p></div>
    <div className="campaign-fields">
      <label>Nome da campanha<input required maxLength={100} value={name} onChange={e => {
        setName(e.target.value);
        if (!customCode) setCode(e.target.value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40));
      }} placeholder="Ex.: Live da Lili" /></label>
      <label>Código do cupom<input required minLength={3} maxLength={40} pattern="[A-Z0-9][A-Z0-9_\-]{2,39}" value={code} onChange={e => { setCustomCode(true); setCode(e.target.value.toUpperCase()); }} placeholder="Ex.: LIVE-LILI" /></label>
      <label>Tabela do cupom<select value={table ?? ''} onChange={e => setTable(catalogCampaignTables.find(p => p === e.target.value) ?? null)}>
        <option value="">Definir depois</option>{catalogCampaignTables.map(p => <option key={p} value={p}>{tableName(p)}</option>)}
      </select></label>
    </div>
    <p className="campaign-note">Quem usar o cupom terá acesso à tabela até o fim da validade. Depois, a conta volta à tabela habitual. Peças em promoção mantêm o preço da planilha.</p>
    <div className="campaign-fields">
      <label>Início da validade<input type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></label>
      <label>Fim da validade<input type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></label>
    </div>
    <label className="campaign-check"><input type="checkbox" checked={signup} onChange={e => setSignup(e.target.checked)} />Oferecer automaticamente a quem se cadastrar em um período</label>
    {signup && <div className="campaign-fields"><label>Cadastros a partir de<input type="datetime-local" value={signupStarts} onChange={e => setSignupStarts(e.target.value)} /></label><label>Cadastros até<input type="datetime-local" value={signupEnds} onChange={e => setSignupEnds(e.target.value)} /></label></div>}
    {save.error && <p role="alert" className="inline-error">{save.error.message}</p>}
    <div className="campaign-actions"><button type="submit" className="primary-button" disabled={save.isPending}>Salvar rascunho</button><button type="button" className="secondary-button" disabled={save.isPending} onClick={onClose}>Cancelar</button></div>
  </form>;
}

function QuoteItems({ campaignId, entry, token }: { campaignId: string; entry: CatalogCampaignUse; token: string }) {
  const [open, setOpen] = useState(false);
  const lines = useQuery({ queryKey: ['campaign-quote-items', campaignId, entry.id], enabled: open, retry: false,
    queryFn: () => api.catalogCampaignQuoteLines(token, campaignId, entry.id) });
  return <div className="campaign-quote-items"><button className="secondary-button" type="button" aria-expanded={open}
    onClick={() => setOpen(!open)}>{open ? 'Ocultar itens' : 'Ver itens do orçamento'}</button>
    {open && <div>{lines.isLoading && <p role="status">Consultando itens…</p>}
      {lines.error && <p role="alert">{lines.error.message}</p>}
      {lines.data && <><p><strong>{lines.data.items.reduce((sum, item) => sum + item.quantity, 0)} peças</strong> no orçamento #{entry.quoteNumber}</p>
        <ul>{lines.data.items.map(item => <li key={item.sku}><strong>{item.description}</strong><small>SKU {item.sku}{item.promotional && ' · Promoção'}</small>
          <span>{item.quantity} × {money.format(item.unitCents / 100)} = {money.format(item.quantity * item.unitCents / 100)}</span></li>)}</ul>
        <p>Subtotal {money.format((entry.totalCents + entry.discountCents) / 100)} · Desconto {money.format(entry.discountCents / 100)} · <strong>Total {money.format(entry.totalCents / 100)}</strong></p></>}
    </div>}
  </div>;
}

function MatchOrder({ cid, entry, token, onClose, onSuccess }: {
  cid: string; entry: CatalogCampaignUse; token: string; onClose: () => void; onSuccess: () => void;
}) {
  const [search,setSearch] = useState(''), [number,setNumber] = useState('');
  const orders = useQuery({ queryKey: ['campaign-orders',cid,entry.id,search], queryFn: () => api.catalogCampaignOrders(token,cid,entry.id,search), enabled: !entry.orderNumber, retry: false });
  const link = useMutation({ mutationFn: () => api.linkCatalogCampaignOrder(token,cid,entry.id,entry.orderNumber ?? number,Boolean(entry.orderNumber)), onSuccess });
  return <div className="campaign-match">
    {entry.orderNumber ? <p>Remover a atribuição do pedido <strong>{entry.orderNumber}</strong> a este cupom?</p> : <>
      <p>Selecione o pedido de <strong>{entry.fullName}</strong>{orders.data && ` · ${orders.data.customerCode}`} que corresponde ao orçamento #{entry.quoteNumber}.</p>
      <label>Buscar pedido<input value={search} maxLength={80} onChange={e => { setSearch(e.target.value); setNumber(''); }} placeholder="Número do pedido" /></label>
      {orders.isFetching && <p role="status">Consultando vendas concluídas…</p>}
      {orders.error && <p role="alert" className="inline-error">{orders.error.message}</p>}
      {orders.data && (orders.data.items.length ? <label>Pedido do CRM<select value={number} onChange={e => setNumber(e.target.value)}>
        <option value="">Selecione um pedido</option>{orders.data.items.map(o => <option key={o.number} value={o.number}>
          {o.number} · {o.date.split('-').reverse().join('/')} · {money.format(o.totalCents/100)}
        </option>)}</select></label> : <p>Nenhuma venda concluída disponível para esse cliente a partir do uso do cupom.</p>)}
    </>}
    {link.error && <p role="alert" className="inline-error">{link.error.message}</p>}
    <div className="campaign-actions"><button className="primary-button" type="button" disabled={(!entry.orderNumber && !number) || link.isPending} onClick={() => link.mutate()}>{entry.orderNumber ? 'Remover vínculo do pedido' : 'Confirmar compra'}</button>
      <button type="button" className="secondary-button" onClick={onClose} disabled={link.isPending}>Cancelar</button></div>
  </div>;
}
const reportDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
function ReportPages({page,size,total,setPage}: {page:number;size:number;total:number;setPage:(value:number)=>void}) {
  if (total <= size) return null;
  return <div className="catalog-pagination"><button type="button" className="secondary-button" disabled={page<=1} onClick={()=>setPage(page-1)}>Anterior</button>
    <span>Página {page} de {Math.ceil(total/size)}</span><button type="button" className="secondary-button" disabled={page*size>=total} onClick={()=>setPage(page+1)}>Próxima</button></div>;
}
function Report({ campaign, token, canManage, onClose }: { campaign: CatalogCampaign; token: string; canManage: boolean; onClose: () => void }) {
  const [page,setPage] = useState(1), [entryId,setEntryId] = useState('');
  const [claimPage,setClaimPage] = useState(1), [signupPage,setSignupPage] = useState(1);
  const [selected,setSelected] = useState<'signups' | 'claims' | 'quotes' | null>(null);
  const report = useQuery({ queryKey: ['campaign-report',campaign.id,page], queryFn: () => api.catalogCampaignReport(token,campaign.id,page), refetchInterval: 30_000, retry: false });
  const data = report.data;
  const start = campaign.signupStartsAt ?? campaign.startsAt;
  const end = campaign.signupEndsAt ?? campaign.endsAt;
  const hasPeriod = Boolean(start && end);
  const view = selected ?? (data?.total ? 'quotes' : data?.claimedAccounts ? 'claims' : hasPeriod ? 'signups' : 'quotes');
  const claims = useQuery({ queryKey: ['campaign-claims',campaign.id,claimPage], queryFn: () => api.catalogCampaignClaims(token,campaign.id,claimPage), enabled: view === 'claims', refetchInterval: 30_000, retry: false });
  const signups = useQuery({ queryKey: ['campaign-signups',campaign.id,signupPage], queryFn: () => api.catalogCampaignSignups(token,campaign.id,signupPage), enabled: hasPeriod, refetchInterval: 30_000, retry: false });
  return <section className="panel catalog-list campaign-report" aria-label="Resultados da campanha">
    <button type="button" className="campaign-back" onClick={onClose}><ChevronLeft size={16}/> Campanhas</button>
    <header className="campaign-report-head"><div><h2>{campaign.name}</h2>
      <p><Ticket size={15} aria-hidden="true"/> Cupom <strong>{campaign.code}</strong></p></div>
      <span className="campaign-status" data-status={statusLabel(campaign)}>{statusLabel(campaign)}</span></header>
    <dl className="campaign-overview">
      <div><dt>Cadastros no período</dt><dd>{signups.data?.total ?? '—'}<small>{!hasPeriod ? 'Período a definir' : signups.error ? 'Falha na atualização' : 'Novas contas no catálogo'}</small></dd></div>
      <div><dt>Ativaram o cupom</dt><dd>{data?.claimedAccounts ?? '—'}<small>Clientes únicos</small></dd></div>
      <div><dt>Orçamentos com cupom</dt><dd>{data?.total ?? '—'}<small>{data ? `${data.users} ${data.users === 1 ? 'cliente' : 'clientes'}` : 'Clientes com orçamento'}</small></dd></div>
      <div><dt>Clientes que compraram</dt><dd>{data?.buyers ?? '—'}<small>Com venda vinculada no CRM</small></dd></div>
    </dl>
    {report.isLoading && <p role="status">Carregando resultados…</p>}
    {report.error && <p role="alert" className="inline-error">{report.error.message} <button type="button" className="campaign-back" onClick={()=>void report.refetch()}>Tentar novamente</button></p>}
    {signups.error && <p role="alert" className="inline-error">{signups.error.message} <button type="button" className="campaign-back" onClick={()=>void signups.refetch()}>Consultar cadastros novamente</button></p>}
    <nav className="catalog-tabs campaign-report-tabs" aria-label="Detalhes da campanha">
      <button type="button" aria-pressed={view==='signups'} onClick={()=>setSelected('signups')}>Cadastros</button>
      <button type="button" aria-pressed={view==='claims'} onClick={()=>setSelected('claims')}>Ativações</button>
      <button type="button" aria-pressed={view==='quotes'} onClick={()=>setSelected('quotes')}>Orçamentos</button>
    </nav>
    {view === 'signups' && <section className="campaign-detail"><h3>Contas criadas no período</h3>
      {start && end ? <p>De {reportDate.format(new Date(start))} até {reportDate.format(new Date(end))} (Brasília). Inclui quem se cadastrou sem ativar o cupom.</p> : <p>Defina um período para consultar os cadastros desta campanha.</p>}
      {hasPeriod && signups.isLoading && <p role="status">Consultando cadastros…</p>}
      {signups.data && <>
        {signups.data.total === 0 && <p className="campaign-empty">Nenhuma conta criada nesse período.</p>}
        <ul className="campaign-results campaign-people">{signups.data.items.map(s => <li key={s.id}><div><strong>{s.fullName}</strong><small>{s.email || s.phone}</small></div><time dateTime={s.createdAt}>{reportDate.format(new Date(s.createdAt))}</time></li>)}</ul>
        <ReportPages page={signupPage} size={signups.data.pageSize} total={signups.data.total} setPage={setSignupPage}/>
      </>}
    </section>}
    {view === 'claims' && <section className="campaign-detail"><h3>Quem ativou o cupom</h3>
      {claims.isLoading && <p role="status">Consultando ativações…</p>}{claims.error && <p role="alert" className="inline-error">{claims.error.message}</p>}
      {claims.data && <>{claims.data.total === 0 && <p className="campaign-empty">Nenhum cliente ativou este cupom.</p>}
        <ul className="campaign-results campaign-people">{claims.data.items.map(s => <li key={s.accountId}><div><strong>{s.fullName}</strong><small>{s.email || s.phone}</small></div><time dateTime={s.claimedAt}>{reportDate.format(new Date(s.claimedAt))}</time></li>)}</ul>
        <ReportPages page={claimPage} size={claims.data.pageSize} total={claims.data.total} setPage={setClaimPage}/>
      </>}
    </section>}
    {view === 'quotes' && data && <section className="campaign-detail"><div className="campaign-report-head"><h3>Orçamentos e compras</h3>
      <span>Total orçado <strong>{money.format(Number(data.quotedCents)/100)}</strong></span></div>
      {data.items.length === 0 && <p className="campaign-empty">Nenhum orçamento salvo com este cupom.</p>}
      <ul className="campaign-results">{data.items.map(u => <li key={u.id}><div className="campaign-use">
        <div><strong>{u.fullName}</strong><small>{[u.customerCode,u.email || u.phone].filter(Boolean).join(' · ')}</small></div>
        <div>Orçamento #{u.quoteNumber}<small>{date.format(new Date(u.usedAt))}</small>{u.shareRequestedAt && <small>Compartilhamento solicitado em {date.format(new Date(u.shareRequestedAt))}</small>}
          <details className="campaign-ref"><summary>Ref. {u.quoteId.slice(-8)}</summary><code>{u.quoteId}</code></details></div>
        <div>{money.format(u.totalCents/100)}<small>Desconto de {money.format(u.discountCents/100)}</small></div>
        <div><strong>{u.saleCents !== null ? 'Compra confirmada' : u.orderNumber ? 'Venda indisponível' : 'Sem compra confirmada'}</strong>
          {u.orderNumber && <small>Pedido {u.orderNumber}{u.saleCents !== null ? ' · ' + money.format(u.saleCents/100) : ''}</small>}</div>
        {canManage && <button type="button" className="secondary-button" onClick={() => setEntryId(u.id)}><Link2 size={15}/>{u.orderNumber ? 'Revisar vínculo' : 'Vincular pedido'}</button>}
      </div><QuoteItems campaignId={campaign.id} entry={u} token={token} />{entryId === u.id && <MatchOrder cid={campaign.id} entry={u} token={token} onClose={() => setEntryId('')} onSuccess={() => { setEntryId(''); void report.refetch(); }} />}</li>)}</ul>
      <ReportPages page={page} size={data.pageSize} total={data.total} setPage={setPage}/>
    </section>}
  </section>;
}

const weekdays = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
function LiveTiming({token}: {token: string}) {
  const [open,setOpen] = useState(false);
  const stats = useQuery({queryKey: ['catalog-live-slots'],queryFn: () => api.catalogLiveSlots(token),enabled: open,staleTime: 0});
  const slots = stats.data?.items ?? [];
  const summary = compareLiveSlots(slots);
  const label = (slot: typeof slots[number]) => weekdays[slot.weekday] + ', ' + slot.hour + 'h–' + (slot.hour+1) + 'h';
  return <details className="campaign-live-slots" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Melhores dias e horários das lives</summary>
    {open && <><p>Lives encerradas com início informado, agrupadas pelo horário de Brasília. Cada live usa uma campanha. Compradores entram na comparação quando a equipe vincula a venda.</p>
      {stats.isLoading && <p>Consultando histórico…</p>}{stats.error && <p role="alert">{stats.error.message}</p>}
      {stats.data && <><strong>{summary.best ? 'Maior média de compradores por live: ' + label(summary.best) : summary.message}</strong>
        {slots.length > 0 && <div className="campaign-slot-scroll"><table className="campaign-slot-table">
          <thead><tr><th>Dia e horário</th><th>Lives</th><th>Ativações</th><th>Orçamentos</th><th>Compradores</th><th>Compradores por live</th></tr></thead>
          <tbody>{slots.map(s => <tr key={label(s)}><th scope="row">{label(s)}</th><td>{s.lives}</td><td>{s.activations}</td><td>{s.quotes}</td><td>{s.buyers}</td>
            <td>{(s.buyers/s.lives).toLocaleString('pt-BR',{maximumFractionDigits:2})}</td></tr>)}</tbody></table></div>}</>}
    </>}
  </details>;
}

function LiveTimeForm({campaign,token,onSaved}: {campaign: CatalogCampaign;token: string;onSaved:(c: CatalogCampaign)=>void}) {
  const [value,setValue] = useState(campaign.liveLocal ?? '');
  const save = useMutation({mutationFn: () => api.saveLiveTime(token,campaign,value || null),onSuccess:onSaved});
  return <details><summary>{campaign.liveLocal ? 'Início da live · ' + campaign.liveLocal.split('T').reverse().join(' · ') : 'Informar quando a live começou'}</summary>
    <form className="campaign-fields" onSubmit={e => { e.preventDefault();save.mutate(); }}>
      <label>Início real da live (Brasília)<input type="datetime-local" value={value} onChange={e=>setValue(e.target.value)} /></label>
      <button type="submit" disabled={save.isPending || value === (campaign.liveLocal ?? '')} className="secondary-button">Salvar horário</button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </form></details>;
}

export function CatalogCampaigns() {
  const { token,user } = useAuth();
  const { canAccess } = usePermissions();
  const canManage = canAccess('commercial.manage') && (user?.role === 'ADMIN' || user?.role === 'MANAGER');
  const qc = useQueryClient();
  const [editing,setEditing] = useState<CatalogCampaign | 'new' | null>(null);
  const [report,setReport] = useState<CatalogCampaign | null>(null);
  const [notice,setNotice] = useState('');
  const campaigns = useQuery({ queryKey: ['catalog-campaigns'], queryFn: () => api.catalogCampaigns(token!), enabled: Boolean(token), retry: false });
  function refreshed(c: CatalogCampaign) {
    qc.setQueryData<{items: CatalogCampaign[]}>(['catalog-campaigns'], old => ({ items: [c,...(old?.items ?? []).filter(i => i.id !== c.id)] }));
    void qc.invalidateQueries({ queryKey: ['catalog-campaigns'] });
  }
  const change = useMutation({ mutationFn: (c: CatalogCampaign) => api.setCatalogCampaignActive(token!,c,c.status !== 'active'), onSuccess: c => { refreshed(c); setNotice(c.status === 'active' ? 'Campanha ativada para o período escolhido.' : 'Campanha pausada.'); } });
  if (!token) return null;
  if (editing && canManage) return <CampaignForm campaign={editing === 'new' ? undefined : editing} token={token} onClose={() => setEditing(null)} onSaved={c => { refreshed(c); setEditing(null); setNotice('Rascunho salvo.'); }} />;
  if (report) return <Report campaign={report} token={token} canManage={canManage} onClose={() => setReport(null)} />;
  return <section className="panel catalog-list campaigns" aria-label="Campanhas de desconto">
    <div className="catalog-list-header"><div><h2>Campanhas e cupons</h2><p>Acompanhe os descontos das lives e as compras que vieram de cada campanha.</p></div>
      {canManage && <button type="button" className="primary-button" onClick={() => { setEditing('new'); setNotice(''); change.reset(); }}><Plus size={16}/>Nova campanha</button>}</div>
    {notice && <p role="status" className="catalog-saved">{notice}</p>}
    {(campaigns.error || change.error) && <p role="alert" className="inline-error">{(campaigns.error || change.error)?.message}</p>}
    {campaigns.isLoading && <p role="status">Carregando campanhas…</p>}
    {campaigns.data?.items.length === 0 && <p className="catalog-empty">Crie uma campanha para preparar o primeiro cupom.</p>}
    <LiveTiming token={token} />
    <ul className="campaign-list">{campaigns.data?.items.map(c => <li key={c.id}>
      <div className="campaign-card-head"><div className="campaign-ticket"><Ticket size={20}/></div><div><h3>{c.name}</h3><code>{c.code}</code>
        {c.status === 'active' && <button type="button" className="campaign-copy" aria-label={`Copiar cupom ${c.code}`} onClick={async () => {
          try { await navigator.clipboard.writeText(c.code); setNotice(`Cupom ${c.code} copiado.`); }
          catch { setNotice(`Copie este código para compartilhar: ${c.code}`); }
        }}><Copy size={13}/></button>}</div><span className="campaign-status" data-status={statusLabel(c)}>{statusLabel(c)}</span></div>
      {canManage && <LiveTimeForm key={c.id + (c.liveLocal ?? '')} campaign={c} token={token} onSaved={updated => { refreshed(updated); void qc.invalidateQueries({queryKey:['catalog-live-slots']}); setNotice('Horário da live salvo.'); }} />}
      <div className="campaign-card-body"><strong>{benefit(c)}</strong><span><CalendarDays size={15}/>{c.startsAt && c.endsAt ? `${date.format(new Date(c.startsAt))} até ${date.format(new Date(c.endsAt))}` : 'Validade a definir'}</span></div>
      <div className="campaign-actions">
        {canManage && c.status === 'draft' && <button type="button" className="secondary-button" onClick={() => { setEditing(c); setNotice(''); change.reset(); }}><Pencil size={15}/>Editar rascunho</button>}
        {canManage && <button type="button" className="secondary-button" disabled={change.isPending || (c.status !== 'active' && !(c.benefitValue && c.startsAt && c.endsAt))} onClick={() => {setNotice('');change.mutate(c);}}>{c.status === 'active' ? 'Pausar campanha' : 'Ativar campanha'}</button>}
        <button type="button" className="secondary-button" onClick={() => setReport(c)}><BarChart3 size={15}/>Ver resultados</button>
      </div>
    </li>)}</ul>
  </section>;
}
