import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, Link2, RefreshCw, Search, Settings2, Tag, Users, X } from 'lucide-react';
import type { CatalogCustomer, CatalogCustomerMatch, CatalogCustomerUpdate } from '@olist-crm/shared';
import { api } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import { usePermissions } from '../hooks/usePermissions';
import './catalogCustomers.css';

const TIERS = [5, 4, 3, 2, 1] as const;
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });

function useSearchTerm(value: string) {
  const [term, setTerm] = useState(value.trim());
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(value.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [value]);
  return term;
}

function CustomerEditor({ customer, onClose, onSaved }: {
  customer: CatalogCustomer; onClose: () => void; onSaved: (saved: CatalogCustomer) => void;
}) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [priceTier, setPriceTier] = useState(customer.price_tier);
  const [confirmContact, setConfirmContact] = useState(false);
  const [linked, setLinked] = useState<CatalogCustomerMatch | null>(customer.customer_code ?
    { id: '', code: customer.customer_code, name: customer.customer_name || customer.customer_code } : null);
  const [searching, setSearching] = useState(!linked);
  const [search, setSearch] = useState(customer.email_verified && customer.email ? customer.email : customer.full_name);
  const term = useSearchTerm(search);
  const matches = useQuery({
    queryKey: ['catalog-customer-matches', term],
    queryFn: ({ signal }) => api.catalogCustomerMatches(token!, term, signal),
    enabled: Boolean(token && searching && search.trim() === term && term.length >= 2),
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
  const changed = priceTier !== customer.price_tier || (linked?.code ?? null) !== customer.customer_code;
  const needsConfirmation = Boolean(linked && linked.code !== customer.customer_code)
    || (priceTier < 5 && priceTier !== customer.price_tier && !customer.contact_confirmed_at);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (changed && (!needsConfirmation || confirmContact)) {
      mutation.mutate({ priceTier, customerCode: linked?.code ?? null, updatedAt: customer.updated_at, confirmContact: needsConfirmation });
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
      <div className="catalog-drawer-body">
        <section className="catalog-field">
          <h3><Link2 size={18} /> Vínculo com o CRM</h3>
          {linked && <div className="catalog-linked"><Check size={18} /><span><strong>{linked.name}</strong><small>{linked.code}</small></span>
            <button type="button" className="catalog-text-button" disabled={mutation.isPending} onClick={() => setSearching(!searching)}>{searching ? 'Fechar busca' : 'Trocar'}</button>
            <button type="button" className="catalog-text-button" disabled={mutation.isPending} onClick={() => { setLinked(null); setSearching(true); }}>Remover</button>
          </div>}
          {searching && <>
            <p>Selecione o cadastro correto pela busca. O vínculo é opcional.</p>
            <label className="catalog-search"><Search size={18} /><input type="search" aria-label="Buscar cliente no CRM" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nome, CL, telefone ou e-mail" maxLength={120} /></label>
            {matches.isFetching && <p role="status">Buscando no CRM…</p>}
            {matches.isError && <p role="alert" className="inline-error">Não foi possível buscar no CRM. <button className="catalog-text-button" type="button" onClick={() => void matches.refetch()}>Tentar de novo</button></p>}
            {term === search.trim() && matches.data && (matches.data.length ? <ul className="catalog-matches">
              {matches.data.map(result => <li key={result.id}><button type="button" disabled={mutation.isPending} onClick={() => { setLinked(result); setConfirmContact(false); setSearching(false); }}>
                <span><strong>{result.name}</strong><small>{result.code}</small></span><span className="catalog-match-link">Vincular <ArrowRight size={15} /></span>
              </button></li>)}
            </ul> : <p>Nenhum cliente encontrado. Tente pelo CL ou parte do nome.</p>)}
          </>}
        </section>
        <fieldset className="catalog-field">
          <legend><Tag size={18} /> Tabela de preços</legend>
          <div className="catalog-tier-options">
            {TIERS.map(tier => <label key={tier} className="catalog-tier-option">
              <input type="radio" name="priceTier" value={tier} checked={tier === priceTier} disabled={mutation.isPending} onChange={() => setPriceTier(tier)} />
              <span><strong>+{tier}</strong>{tier === 5 && <small>Padrão</small>}</span>
            </label>)}
          </div>
          <p>{priceTier === 5 ? 'Esta conta verá o preço padrão e as promoções do catálogo.' : `Aplica a coluna +${priceTier} aos itens elegíveis. As peças em promoção mantêm seu preço promocional.`}</p>
        </fieldset>
        {needsConfirmation && <div className="catalog-field">
          <label><input type="checkbox" checked={confirmContact} disabled={mutation.isPending} onChange={event => setConfirmContact(event.target.checked)} /> Conferi o contato do cliente por um canal conhecido da XP</label>
          <p>Use um contato que a XP já conhece para conferir quem criou a conta.</p>
        </div>}
      </div>
      <footer className="catalog-drawer-footer">
        {mutation.isError && <p role="alert" className="inline-error">{mutation.error.message}</p>}
        <div><button type="button" className="secondary-button" disabled={mutation.isPending} onClick={onClose}>Cancelar</button>
          <button className="primary-button" disabled={mutation.isPending || !changed || (needsConfirmation && !confirmContact)}><Check size={17} /> {mutation.isPending ? 'Salvando…' : 'Salvar vínculo e tabela'}</button></div>
      </footer>
    </form>
  </dialog>;
}

function PricingRules() {
  return <section className="panel catalog-rules" aria-label="Regras comerciais">
    <h2>Regras comerciais</h2>
    <dl>
      <div><dt><Users size={19} /> Tabela padrão</dt><dd>Visitantes e novos cadastros começam na tabela +5.</dd></div>
      <div><dt><Tag size={19} /> Tabela por cliente</dt><dd>A equipe define a tabela na aba Cadastros. A condição é aplicada à conta quando o cliente entra.</dd></div>
      <div><dt><Check size={19} /> Preços promocionais</dt><dd>As peças em promoção mantêm o preço da promoção nas tabelas do CRM. Itens sem preço na coluna escolhida usam a tabela +5.</dd></div>
    </dl>
    <div className="catalog-rule-future"><div><h3>Fidelidade por volume de compras</h3><p>Quando houver uma regra de fidelidade, ela poderá conceder uma tabela ao atingir um valor de compras.</p></div><span className="catalog-pill">Em planejamento</span></div>
  </section>;
}

export function CatalogCustomersPage() {
  const { token, user } = useAuth();
  const { canAccess } = usePermissions();
  const [view, setView] = useState<'accounts' | 'rules'>('accounts');
  const [search, setSearch] = useState('');
  const term = useSearchTerm(search);
  const [unlinked, setUnlinked] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<CatalogCustomer | null>(null);
  const [saved, setSaved] = useState<CatalogCustomer | null>(null);
  const canManage = canAccess('commercial.manage') && (user?.role === 'ADMIN' || user?.role === 'MANAGER');
  const query = useQuery({
    queryKey: ['catalog-customers', term, unlinked, page],
    queryFn: () => api.catalogCustomers(token!, { search: term, unlinked, page }),
    enabled: Boolean(token && view === 'accounts'), refetchInterval: 30_000, retry: false,
  });
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / (query.data?.pageSize ?? 50)));
  useEffect(() => { if (query.data && page > pageCount) setPage(pageCount); }, [query.data, page, pageCount]);

  return <div className="page-stack catalog-customers-page">
    <header className="catalog-hero">
      <div><p className="eyebrow">Clientes</p><h1>Orçamento Fácil</h1><p>Vincule cadastros ao CRM e gerencie a tabela de preços de cada conta.</p></div>
      <div className="catalog-default"><Tag size={19} /><span><small>Tabela padrão</small><strong>+5</strong></span></div>
    </header>
    <nav className="catalog-tabs" aria-label="Gestão do Orçamento Fácil">
      <button type="button" aria-pressed={view === 'accounts'} onClick={() => setView('accounts')}><Users size={18} /> Cadastros</button>
      <button type="button" aria-pressed={view === 'rules'} onClick={() => setView('rules')}><Settings2 size={18} /> Regras comerciais</button>
    </nav>
    {view === 'rules' ? <PricingRules /> : <section className="panel catalog-list" aria-label="Cadastros do Orçamento Fácil">
      <div className="catalog-list-header"><div><h2>Cadastros do catálogo</h2>{query.data && <p>{query.data.total} {query.data.total === 1 ? 'cadastro' : 'cadastros'}</p>}</div>
        <button type="button" className="secondary-button" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw size={16} /> Atualizar</button>
      </div>
      <div className="catalog-filters">
        <label className="catalog-search"><Search size={18} /><input type="search" aria-label="Buscar cadastro no catálogo" value={search} maxLength={120} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Nome, loja, e-mail, telefone ou CL" /></label>
        <div className="catalog-segmented" aria-label="Filtrar por vínculo">
          <button type="button" aria-pressed={!unlinked} onClick={() => { setUnlinked(false); setPage(1); }}>Todos</button>
          <button type="button" aria-pressed={unlinked} onClick={() => { setUnlinked(true); setPage(1); }}>Sem vínculo</button>
        </div>
      </div>
      {saved && <p role="status" className="catalog-saved"><Check size={17} /> {saved.full_name} agora usa a tabela +{saved.price_tier}{saved.customer_code ? ` · ${saved.customer_code} vinculado` : ''}.</p>}
      {query.isLoading && <p className="catalog-empty" role="status">Carregando cadastros…</p>}
      {query.isError && <p role="alert" className="inline-error">{query.error.message}</p>}
      {query.data && (query.data.items.length ? <>
        <ul className="catalog-accounts">
          {query.data.items.map(customer => <li key={customer.id} className="catalog-account">
            <div className="catalog-account-name"><span className="catalog-avatar" aria-hidden="true">{customer.full_name.trim().slice(0, 1).toUpperCase()}</span><div>
              <strong>{customer.full_name}</strong><small>{[customer.company, [customer.city, customer.state].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') || `Cadastro em ${dateFormat.format(new Date(customer.created_at))}`}</small>
            </div></div>
            <div className="catalog-contact">
              {customer.email && <span>{customer.email} {customer.email_verified && <Check size={14} aria-label="E-mail confirmado" />}</span>}
              {customer.phone && <span>{customer.phone} {customer.phone_verified && <Check size={14} aria-label="Telefone confirmado" />}</span>}
              {customer.contact_confirmed_at ? <small>Conferido pela equipe</small> : <small>Aguardando conferência</small>}
            </div>
            <div className="catalog-account-link">{customer.customer_code ? <><strong><Link2 size={15} /> {customer.customer_code}</strong><small>{customer.customer_name}</small></> : <span className="catalog-pill catalog-pending">Sem vínculo</span>}</div>
            <div className="catalog-account-tier"><span className={`catalog-pill${customer.price_tier < 5 ? ' catalog-special' : ''}`}>+{customer.price_tier} {customer.price_tier === 5 && <small>Padrão</small>}</span></div>
            {canManage && <button type="button" className="secondary-button catalog-edit-button" aria-label={`${customer.customer_code ? 'Editar' : 'Vincular'} ${customer.full_name}`} onClick={() => { setSaved(null); setEditing(customer); }}>
              {customer.customer_code ? 'Editar' : 'Vincular'} <ArrowRight size={15} />
            </button>}
          </li>)}
        </ul>
        {pageCount > 1 && <div className="catalog-pagination"><button type="button" className="secondary-button" disabled={page === 1} onClick={() => setPage(page - 1)}><ArrowLeft size={16} /> Anterior</button>
          <span>Página {page} de {pageCount}</span><button type="button" className="secondary-button" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Próxima <ArrowRight size={16} /></button></div>}
      </> : <p className="catalog-empty">{term ? 'Nenhum cadastro corresponde à busca.' : unlinked ? 'Todos os cadastros já estão vinculados.' : 'Os cadastros aparecerão aqui quando clientes criarem uma conta.'}</p>)}
    </section>}
    {editing && <CustomerEditor key={editing.id} customer={editing} onClose={() => setEditing(null)} onSaved={result => { setEditing(null); setSaved(result); }} />}
  </div>;
}
