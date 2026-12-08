import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Calculator, Check, Search } from 'lucide-react';
import type { CatalogCustomerMatch, CatalogLoyaltyPeriod, CatalogLoyaltyRules, CatalogLoyaltySettings } from '@olist-crm/shared';
import { api } from '../lib/api';
import { useAuth } from '../hooks/useAuth';

const tiers = [4, 3, 2, 1] as const;
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const amount = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function parseCents(input: string) {
  const text = input.trim();
  if (!text) return undefined;
  const decimal = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text)
    ? text.replaceAll('.', '').replace(',', '.')
    : /^\d+\.\d{1,2}$/.test(text) ? text : '';
  if (!decimal) return NaN;
  const [whole, fraction = ''] = decimal.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 100_000_000_000 ? cents : NaN;
}

function LoyaltyEditor({ settings, token, canManage, onSaved, reload }: {
  settings: CatalogLoyaltySettings; token: string; canManage: boolean;
  onSaved: (settings: CatalogLoyaltySettings) => void; reload: () => void;
}) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [periodDays, setPeriodDays] = useState<CatalogLoyaltyPeriod>(settings.periodDays);
  const [inputs, setInputs] = useState(() => Object.fromEntries(settings.thresholds.map(row => [row.tier, amount.format(row.minimumCents / 100)])));
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CatalogCustomerMatch | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [searched, setSearched] = useState('');
  const matches = useQuery({
    queryKey: ['catalog-loyalty-customers', searched],
    enabled: canManage && searched.length >= 2 && !selected,
    queryFn: ({ signal }) => api.catalogCustomerMatches(token, searched, signal),
    retry: false,
  });
  const thresholds = tiers.flatMap(tier => {
    const minimumCents = parseCents(inputs[tier] ?? '');
    return minimumCents === undefined ? [] : [{ tier, minimumCents }];
  });
  const invalid = thresholds.some(row => !Number.isFinite(row.minimumCents))
    ? 'Preencha as faixas com valores em reais acima de zero.'
    : thresholds.some((row, index) => index > 0 && row.minimumCents <= thresholds[index - 1]!.minimumCents)
      ? 'Cada tabela mais barata precisa de um valor maior que a anterior.'
      : enabled && !thresholds.length ? 'Preencha uma faixa para ativar a fidelidade.' : '';
  const rules: CatalogLoyaltyRules = { enabled, periodDays, thresholds };
  const changed = enabled !== settings.enabled || periodDays !== settings.periodDays ||
    thresholds.length !== settings.thresholds.length ||
    thresholds.some(row => !settings.thresholds.some(saved => saved.tier === row.tier && saved.minimumCents === row.minimumCents));
  const save = useMutation({
    mutationFn: () => api.saveCatalogLoyalty(token, rules, settings.revision),
    onSuccess: onSaved,
  });
  const preview = useMutation({
    mutationFn: ({ rules: draft, customer }: { rules: CatalogLoyaltyRules; customer: CatalogCustomerMatch }) =>
      api.previewCatalogLoyalty(token, draft, customer.id),
  });
  const previewCurrent = preview.variables?.customer.id === selected?.id &&
    JSON.stringify(preview.variables?.rules) === JSON.stringify(rules);

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (canManage && changed && !invalid && !save.isPending) save.mutate();
  }

  return <div className="catalog-loyalty-grid">
    <form className="catalog-loyalty-card" onSubmit={submit}>
      <div className="catalog-loyalty-heading">
        <div><h3>Fidelidade por faturamento</h3><p>Escolha o período e o valor mínimo de compras concluídas para cada tabela.</p></div>
        <label className="catalog-loyalty-toggle">
          <input type="checkbox" checked={enabled} disabled={!canManage || save.isPending} onChange={event => setEnabled(event.target.checked)} />
          Ativar fidelidade
        </label>
      </div>
      <label className="catalog-loyalty-label">Período de compras
        <select value={periodDays ?? ''} disabled={!canManage || save.isPending} onChange={event => {
          setPeriodDays(event.target.value ? Number(event.target.value) as 90 | 180 | 365 : null);
        }}>
          <option value="">Histórico completo</option>
          {[90, 180, 365].map(days => <option key={days} value={days}>Últimos {days} dias</option>)}
        </select>
      </label>
      <fieldset className="catalog-loyalty-tiers" disabled={!canManage || save.isPending}>
        <legend>Faixas de faturamento</legend>
        {tiers.map(tier => <label key={tier} className="catalog-loyalty-tier">
          <span className="catalog-loyalty-tier-name">Tabela <strong>+{tier}</strong></span>
          <span className="catalog-loyalty-amount"><span aria-hidden="true">R$</span>
            <input inputMode="decimal" placeholder="Sem faixa" maxLength={20} aria-label={`Faturamento mínimo para +${tier}`}
              value={inputs[tier] ?? ''} onChange={event => setInputs({ ...inputs, [tier]: event.target.value })} />
          </span>
        </label>)}
      </fieldset>
      <p>Sem atingir uma faixa, a conta automática usa +5. A tabela manual e os preços promocionais mantêm prioridade.</p>
      {submitted && invalid && <p role="alert" className="inline-error">{invalid}</p>}
      {save.isError && <p role="alert" className="inline-error">{save.error.message} <button type="button" className="catalog-text-button" onClick={reload}>Recarregar regras</button></p>}
      {canManage && <div className="catalog-loyalty-actions">
        <button className="primary-button" disabled={!changed || save.isPending}><Check size={16} /> {save.isPending ? 'Salvando…' : 'Salvar regras'}</button>
      </div>}
    </form>
    {canManage && <section className="catalog-loyalty-card" aria-labelledby="catalog-loyalty-preview-title">
      <div className="catalog-loyalty-heading">
        <div><h3 id="catalog-loyalty-preview-title">Simular para um cliente</h3><p>Confira a tabela com os valores acima antes de salvar.</p></div>
        <Calculator size={22} aria-hidden="true" />
      </div>
      <form className="catalog-loyalty-search" onSubmit={event => { event.preventDefault(); setSelected(null); setSearched(search.trim()); }}>
        <label className="catalog-search"><Search size={18} /><input type="search" aria-label="Buscar cliente para simular" placeholder="Nome, CL ou telefone" value={search} onChange={event => setSearch(event.target.value)} minLength={2} maxLength={120} required /></label>
        <button className="secondary-button" disabled={search.trim().length < 2}>Buscar</button>
      </form>
      {matches.isFetching && <p role="status">Buscando clientes…</p>}
      {matches.isError && !selected && <p role="alert" className="inline-error">A busca de clientes falhou. <button type="button" className="catalog-text-button" onClick={() => void matches.refetch()}>Tentar novamente</button></p>}
      {!selected && searched && matches.isSuccess && (matches.data.length ? <ul className="catalog-matches">
        {matches.data.map(customer => <li key={customer.id}><button type="button" onClick={() => setSelected(customer)}>
          <span><strong>{customer.name}</strong><small>{customer.code}</small></span><span className="catalog-match-link">Selecionar</span>
        </button></li>)}
      </ul> : <p>Nenhum cliente encontrado.</p>)}
      {selected && <>
        <div className="catalog-linked"><Check size={17} /><span><strong>{selected.name}</strong><small>{selected.code}</small></span></div>
        <button type="button" className="secondary-button" disabled={Boolean(invalid) || preview.isPending} onClick={() => preview.mutate({ rules, customer: selected })}>
          <Calculator size={16} /> {preview.isPending ? 'Calculando…' : 'Simular tabela'}
        </button>
      </>}
      {previewCurrent && preview.isError && <p role="alert" className="inline-error">{preview.error.message}</p>}
      {previewCurrent && preview.data && <div className="catalog-loyalty-result" role="status">
        <p>Faturamento elegível <strong>{brl.format(preview.data.qualifyingCents / 100)}</strong></p>
        <p>Compras consideradas <strong>{preview.data.qualifyingOrders}</strong></p>
        <p>Tabela simulada <strong>+{preview.data.priceTier}</strong></p>
      </div>}
    </section>}
  </div>;
}

export function CatalogLoyaltyPanel({ canManage }: { canManage: boolean }) {
  const { token } = useAuth();
  const [saved, setSaved] = useState(false);
  const query = useQuery({
    queryKey: ['catalog-loyalty-settings'], enabled: Boolean(token), retry: false,
    queryFn: () => api.catalogLoyaltySettings(token!),
  });
  return <section className="panel catalog-rules" aria-label="Regras comerciais">
    <h2>Regras comerciais</h2>
    {saved && <p className="catalog-saved" role="status"><Check size={17} /> Regras salvas.</p>}
    {query.isPending && <p role="status">Carregando regras…</p>}
    {query.isError && <p role="alert" className="inline-error">{query.error.message} <button type="button" className="catalog-text-button" onClick={() => void query.refetch()}>Tentar novamente</button></p>}
    {token && query.data && <LoyaltyEditor key={query.data.revision} settings={query.data} token={token} canManage={canManage}
      onSaved={() => { setSaved(true); void query.refetch(); }} reload={() => void query.refetch()} />}
  </section>;
}
