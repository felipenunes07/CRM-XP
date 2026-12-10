import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, Link2, Pencil, RefreshCw, Search, Tag, Trash2, X } from 'lucide-react';
import type { CatalogCustomer, CatalogCustomerMatch, CatalogCustomerUpdate, CatalogSpecialPriceColumn } from '@olist-crm/shared';
import { api } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import { usePermissions } from '../hooks/usePermissions';
import './catalogCustomers.css';
import { useSearchParams } from 'react-router-dom';
import { CatalogSeparation } from './CatalogSeparation';
import { CatalogCampaigns } from './CatalogCampaigns';

type PriceChoice = CatalogCustomer['price_tier'] | CatalogSpecialPriceColumn;
const choices: { value: PriceChoice; label: string }[] = [
  { value: 5, label: '+5' }, { value: 4, label: '+4' },
  { value: 3, label: '+3' }, { value: 2, label: '+2' },
  { value: 1, label: '+1' }, { value: '0', label: '0' },
  { value: '-1', label: '−1' }, { value: '-2', label: '−2' },
  { value: '3%', label: '−3%' }, { value: '5%', label: '−5%' },
];
const currentPrice = (account: CatalogCustomer) => account.price_column ?? account.price_tier;
const priceLabel = (account: CatalogCustomer) => choices.find(option => option.value === currentPrice(account))?.label;
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });

function useSearchTerm(value: string) {
  const [term, setTerm] = useState(value.trim());
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(value.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [value]);
  return term;
}

function CustomerEditor({ customer, initialSection, onClose, onSaved }: {
  customer: CatalogCustomer; initialSection: 'price' | 'link'; onClose: () => void; onSaved: (saved: CatalogCustomer) => void;
}) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [priceTier, setPriceTier] = useState<PriceChoice>(() => currentPrice(customer));
  const [confirmContact, setConfirmContact] = useState(false);
  const [linked, setLinked] = useState<CatalogCustomerMatch | null>(customer.customer_code ?
    { id: customer.crm_customer_id ?? '', code: customer.customer_code, name: customer.customer_name || customer.customer_code } : null);
  const [searching, setSearching] = useState(!linked && initialSection === 'link');
  const [search, setSearch] = useState('');
  const term = useSearchTerm(search);
  const matches = useQuery({
    queryKey: ['catalog-customer-matches', term],
    queryFn: ({ signal }) => api.catalogCustomerMatches(token!, term, signal),
    enabled: Boolean(token && searching && search.trim() === term),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (input: CatalogCustomerUpdate) => api.updateCatalogCustomer(token!, customer.id, input),
    onSuccess: saved => {
      void queryClient.invalidateQueries({ queryKey: ['catalog-customers'] });
      onSaved(saved);
    },
  });
  useEffect(() => { dialog.current?.showModal(); }, []);
  const linkChanged = (linked?.code ?? null) !== customer.customer_code || Boolean(linked && linked.id !== (customer.crm_customer_id ?? ''));
  const linkNeedsConfirmation = Boolean(linked && (linkChanged || !customer.crm_customer_id || !customer.contact_confirmed_at));
  const changed = priceTier !== currentPrice(customer) || linkChanged || linkNeedsConfirmation;
  const needsConfirmation = linkNeedsConfirmation
    || (priceTier !== 5 && priceTier !== currentPrice(customer) && !customer.contact_confirmed_at);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (changed && (!needsConfirmation || confirmContact)) {
      mutation.mutate({ priceTier: typeof priceTier === 'number' ? priceTier : 5, priceColumn: typeof priceTier === 'string' ? priceTier : null, pricingMode: 'manual', customerCode: linked?.code ?? null, updatedAt: customer.updated_at, confirmContact: needsConfirmation });
    }
  }

  return <dialog ref={dialog} className="catalog-drawer" aria-labelledby="catalog-edit-title" onCancel={event => {
    event.preventDefault();
    if (!mutation.isPending) onClose();
  }}>
    <form onSubmit={submit} className="catalog-drawer-layout">
      <header className="catalog-drawer-header">
        <div><p className="eyebrow">Cadastro do Orçamento Fácil</p><h2 id="catalog-edit-title">{customer.full_name}</h2>
          <p>{[customer.company, customer.email, customer.phone].filter(Boolean).join(' · ')}</p></div>
        <button type="button" className="secondary-button catalog-icon" aria-label="Fechar configuração" disabled={mutation.isPending} onClick={onClose}><X size={19} /></button>
      </header>
      <div className="catalog-drawer-body" data-section={initialSection}>
        <section className="catalog-field">
          <h3><Link2 size={18} /> Cliente no CRM</h3>
          {linked && <div className="catalog-linked"><Check size={18} /><span><strong>{linked.name}</strong><small>{linked.code}</small></span>
            <button type="button" className="catalog-text-button" disabled={mutation.isPending} onClick={() => setSearching(!searching)}>{searching ? 'Fechar busca' : 'Trocar'}</button>
            <button type="button" className="catalog-text-button" disabled={mutation.isPending} onClick={() => { setLinked(null); setSearching(true); }}>Remover</button>
          </div>}
          {!linked && !searching && <button type="button" className="secondary-button" onClick={() => setSearching(true)}><Link2 size={16} /> Vincular cliente</button>}
          {searching && <>
            <p>Selecione o cliente que poderá consultar os próprios pedidos nesta conta.</p>
            <label className="catalog-search"><Search size={18} /><input type="search" aria-label="Buscar cliente no CRM" value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar por CL, nome, telefone ou e-mail" maxLength={120} /></label>
            {matches.isFetching && <p role="status">Buscando no CRM…</p>}
            {matches.isError && <p role="alert" className="inline-error">Não foi possível buscar no CRM. <button className="catalog-text-button" type="button" onClick={() => void matches.refetch()}>Tentar de novo</button></p>}
            {term === search.trim() && matches.data && (matches.data.length ? <ul className="catalog-matches">
              {matches.data.map(result => <li key={result.id}><button type="button" disabled={mutation.isPending} onClick={() => { setLinked(result); setConfirmContact(false); setSearching(false); }}>
                <span><strong>{result.name}</strong><small>{result.code}</small></span><span className="catalog-match-link">Selecionar <ArrowRight size={15} /></span>
              </button></li>)}
            </ul> : <p>Nenhum cliente encontrado. Tente pelo CL ou parte do nome.</p>)}
          </>}
        </section>
        <fieldset className="catalog-field catalog-price-field">
          <legend><Tag size={18} /> Tabela de preços</legend>
          <p>Escolha a tabela para este cadastro. Atual: <strong>{priceLabel(customer)}</strong>.</p>
          <div className="catalog-tier-options">
            {choices.map(option => <label key={option.value} className="catalog-tier-option">
              <input type="radio" name="priceTier" value={option.value} aria-label={'Tabela ' + option.label} checked={option.value === priceTier} disabled={mutation.isPending} onChange={() => setPriceTier(option.value)} />
              <span><strong>{option.label}</strong>{option.value === 5 && <small>Padrão</small>}</span>
            </label>)}
          </div>
          <p>O catálogo usa o preço da coluna escolhida. Promoções mantêm o valor da oferta. Se a coluna estiver vazia na planilha, o produto mantém o preço padrão.</p>
        </fieldset>
        {needsConfirmation && <div className="catalog-field">
          <label className="catalog-confirm-contact"><input type="checkbox" checked={confirmContact} disabled={mutation.isPending} onChange={event => setConfirmContact(event.target.checked)} /> Conferi o contato do cliente por um canal conhecido da XP</label>
          {linkNeedsConfirmation && <p>O vínculo confirmado libera os pedidos deste cliente para a conta do catálogo.</p>}
        </div>}
      </div>
      <footer className="catalog-drawer-footer">
        {mutation.isError && <p role="alert" className="inline-error">{mutation.error.message}</p>}
        <div><button type="button" className="secondary-button" disabled={mutation.isPending} onClick={onClose}>Cancelar</button>
          <button className="primary-button" disabled={mutation.isPending || !changed || (needsConfirmation && !confirmContact)}><Check size={17} /> {mutation.isPending ? 'Salvando…' : 'Salvar alterações'}</button></div>
      </footer>
    </form>
  </dialog>;
}

export function CatalogCustomersPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('aba') || 'customers';
  const setTab = (value: string) => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (value === 'customers') next.delete('aba'); else next.set('aba',value);
    return next;
  });
  return <div className="page-stack catalog-customers-page">
    <header className="catalog-hero">
      <div><h1>Orçamento Fácil</h1><p>Gerencie clientes, campanhas e a separação dos pedidos do catálogo.</p></div>
      <div className="catalog-default"><Tag size={19} /><span><small>Tabela padrão</small><strong>+5</strong></span></div>
    </header>
    <nav className="catalog-tabs" aria-label="Gerenciamento do Orçamento Fácil">
      <button type="button" aria-pressed={tab === 'customers'} onClick={() => setTab('customers')}>Cadastros</button>
      <button type="button" aria-pressed={tab === 'campaigns'} onClick={() => setTab('campaigns')}>Campanhas e cupons</button>
      <button type="button" aria-pressed={tab === 'separacao'} onClick={() => setTab('separacao')}>Kanban de separação</button>
    </nav>
    {tab === 'separacao' ? <CatalogSeparation /> : tab === 'campaigns' ? <CatalogCampaigns /> : <CatalogCustomerRegistrations />}
  </div>;
}

function CatalogCustomerRegistrations() {
  const { token, user } = useAuth();
  const { canAccess } = usePermissions();
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState<CatalogCustomer | null>(null);
  const [deletedName, setDeletedName] = useState('');
  const deleteDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (deleting) deleteDialog.current?.showModal(); }, [deleting]);
  const removal = useMutation({
    mutationFn: (account: CatalogCustomer) => api.deleteCatalogCustomer(token!, account.id, account.updated_at),
    onSuccess: (_, account) => {
      setDeleting(null); setSaved(null); setDeletedName(account.full_name);
      void queryClient.invalidateQueries({ queryKey: ['catalog-customers'] });
    },
  });
  const [search, setSearch] = useState('');
  const term = useSearchTerm(search);
  const [unlinked, setUnlinked] = useState(false);
  const [table, setTable] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ customer: CatalogCustomer; section: 'price' | 'link' } | null>(null);
  const [saved, setSaved] = useState<CatalogCustomer | null>(null);
  const canManage = canAccess('commercial.manage') && (user?.role === 'ADMIN' || user?.role === 'MANAGER');
  const query = useQuery({
    queryKey: ['catalog-customers', term, unlinked, table, page],
    queryFn: () => api.catalogCustomers(token!, { search: term, unlinked, table, page }),
    enabled: Boolean(token), refetchInterval: 30_000, retry: false,
  });
  const [clock, setClock] = useState(Date.now);
  const hasCoupons = query.data?.items.some(row => row.activeCoupon);
  useEffect(() => {
    if (!hasCoupons) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasCoupons]);
  const serverClock = query.data?.serverNow ? Date.parse(query.data.serverNow) + Math.max(0, clock - query.dataUpdatedAt) : clock;
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / (query.data?.pageSize ?? 50)));
  useEffect(() => { if (query.data && page > pageCount) setPage(pageCount); }, [query.data, page, pageCount]);

  return <>
    <section className="panel catalog-list" aria-label="Cadastros do Orçamento Fácil">
      <div className="catalog-list-header"><div><h2>Cadastros do catálogo</h2>{query.data && <p>{query.data.total} {query.data.total === 1 ? 'cadastro' : 'cadastros'}</p>}</div>
        <button type="button" className="secondary-button" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw size={16} /> Atualizar</button>
      </div>
      <div className="catalog-filters">
        <label className="catalog-search"><Search size={18} /><input type="search" aria-label="Buscar cadastro no catálogo" value={search} maxLength={120} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Nome, loja, e-mail, telefone ou CL" /></label>
        <label className="catalog-table-filter">
          <Tag size={16} aria-hidden="true" />
          <select aria-label="Filtrar por tabela de preços" value={table} onChange={event => { setTable(event.target.value); setPage(1); }}>
            <option value="">Tabelas habituais</option>
            {choices.map(choice => <option key={choice.value} value={choice.value}>Tabela {choice.label}{choice.value === 5 ? ' (padrão)' : ''}</option>)}
          </select>
        </label>
        <div className="catalog-segmented" aria-label="Filtrar por vínculo">
          <button type="button" aria-pressed={!unlinked} onClick={() => { setUnlinked(false); setPage(1); }}>Todos</button>
          <button type="button" aria-pressed={unlinked} onClick={() => { setUnlinked(true); setPage(1); }}>Sem vínculo</button>
        </div>
      </div>
      {deletedName && <p role="status" className="catalog-saved"><Check size={17} /> Cadastro de {deletedName} excluído.</p>}
      {saved && <p role="status" className="catalog-saved"><Check size={17} /> {saved.full_name} ficou com a tabela habitual {priceLabel(saved)}{saved.customer_code ? ` · ${saved.customer_code} vinculado` : ''}.</p>}
      {query.isLoading && <p className="catalog-empty" role="status">Carregando cadastros…</p>}
      {query.isError && <p role="alert" className="inline-error">{query.error.message}</p>}
      {query.data && (query.data.items.length ? <>
        <div className="catalog-column-head" aria-hidden="true"><span>Cadastro</span><span>Contato</span><span>Cliente no CRM</span><span>Tabela</span><span>Ações</span></div>
        <ul className="catalog-accounts">
          {query.data.items.map(customer => {
            const coupon = customer.activeCoupon;
            const seconds = coupon ? Math.max(0, Math.ceil((Date.parse(coupon.endsAt) - serverClock) / 1000)) : 0;
            return <li key={customer.id} className="catalog-account">
            <div className="catalog-account-name"><span className="catalog-avatar" aria-hidden="true">{customer.full_name.trim().slice(0, 1).toUpperCase()}</span><div>
              <strong>{customer.full_name}</strong><small>{[customer.company, [customer.city, customer.state].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') || `Cadastro em ${dateFormat.format(new Date(customer.created_at))}`}</small>
            </div></div>
            <div className="catalog-contact">
              {customer.email && <span>{customer.email} {customer.email_verified && <Check size={14} aria-label="E-mail confirmado" />}</span>}
              {customer.phone && <span>{customer.phone} {customer.phone_verified && <Check size={14} aria-label="Telefone confirmado" />}</span>}
              {customer.contact_confirmed_at ? <small>Conferido pela equipe</small> : <small>Aguardando conferência</small>}
            </div>
            <div className="catalog-account-link">{customer.customer_code ? <><strong><Link2 size={15} /> {customer.customer_code}</strong><small>{customer.customer_name}</small></> : <span className="catalog-pill catalog-pending">Sem vínculo</span>}</div>
            <div className="catalog-account-tier">
              <span className={`catalog-pill${currentPrice(customer) !== 5 ? ' catalog-special' : ''}`}>Habitual {priceLabel(customer)}</span>
              {coupon && seconds > 0 && <div className="catalog-live-price"><strong>Cupom {choices.find(c => String(c.value) === coupon.column)?.label}</strong>
                <small>{coupon.code}</small><time dateTime={coupon.endsAt} title={new Date(coupon.endsAt).toLocaleString('pt-BR')}>Restam {Math.floor(seconds / 3600)}h {Math.floor(seconds / 60) % 60}min {seconds % 60}s</time></div>}
            </div>
            {canManage && <div className="catalog-actions">
              <button type="button" className="secondary-button catalog-change-price" aria-label={`Alterar tabela de ${customer.full_name}, atual ${priceLabel(customer)}`}
                onClick={() => { setDeletedName(''); setSaved(null); setEditing({ customer, section: 'price' }); }}>
                <Pencil size={15} aria-hidden="true" /> Alterar tabela
              </button>
              <button type="button" className="secondary-button catalog-edit-button" aria-label={`${customer.customer_code ? 'Editar vínculo de' : 'Vincular'} ${customer.full_name}`} onClick={() => { setDeletedName(''); setSaved(null); setEditing({ customer, section: 'link' }); }}>
              {customer.customer_code ? 'Editar vínculo' : 'Vincular cliente'} <ArrowRight size={15} />
            </button><button type="button" className="catalog-remove" aria-label={`Excluir cadastro de ${customer.full_name}`} title="Excluir cadastro" onClick={() => { removal.reset(); setDeleting(customer); }}><Trash2 size={17} /></button></div>}
          </li>; })}
        </ul>
        {pageCount > 1 && <div className="catalog-pagination"><button type="button" className="secondary-button" disabled={page === 1} onClick={() => setPage(page - 1)}><ArrowLeft size={16} /> Anterior</button>
          <span>Página {page} de {pageCount}</span><button type="button" className="secondary-button" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Próxima <ArrowRight size={16} /></button></div>}
      </> : <p className="catalog-empty">{table ? 'Nenhum cadastro corresponde aos filtros selecionados.' : term ? 'Nenhum cadastro corresponde à busca.' : unlinked ? 'Todos os cadastros já estão vinculados.' : 'Os cadastros aparecerão aqui quando clientes criarem uma conta.'}</p>)}
    </section>
    {deleting && <dialog ref={deleteDialog} className="catalog-delete-dialog" aria-labelledby="catalog-delete-title" onCancel={event => { event.preventDefault(); if (!removal.isPending) setDeleting(null); }}>
      <div className="catalog-delete-icon"><Trash2 size={23} /></div>
      <h2 id="catalog-delete-title">Excluir cadastro?</h2>
      <p><strong>{deleting.full_name}</strong> perderá o acesso ao Orçamento Fácil. O cliente e os pedidos continuam no CRM.</p>
      <p className="catalog-delete-contact">{[deleting.email, deleting.phone].filter(Boolean).join(' · ')}</p>
      {removal.isError && <p role="alert" className="inline-error">{removal.error.message}</p>}
      <div className="catalog-delete-actions"><button type="button" className="secondary-button" autoFocus disabled={removal.isPending} onClick={() => setDeleting(null)}>Cancelar</button>
        <button type="button" className="catalog-confirm-delete" disabled={removal.isPending} onClick={() => removal.mutate(deleting)}>{removal.isPending ? 'Excluindo…' : 'Excluir cadastro'}</button></div>
    </dialog>}
    {editing && <CustomerEditor key={editing.customer.id} customer={editing.customer} initialSection={editing.section} onClose={() => setEditing(null)} onSaved={result => { setEditing(null); setSaved(result); }} />}
  </>;
}
