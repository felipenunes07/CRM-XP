import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CatalogCustomer, CatalogCustomerUpdate } from '@olist-crm/shared';
import { api } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import { usePermissions } from '../hooks/usePermissions';
import './catalogCustomers.css';

function CustomerEditor({ customer, onClose, onSaved }: { customer: CatalogCustomer; onClose: () => void; onSaved: () => void }) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const [priceTier, setPriceTier] = useState(customer.price_tier);
  const [customerCode, setCustomerCode] = useState(customer.customer_code || '');
  const mutation = useMutation({
    mutationFn: (input: CatalogCustomerUpdate) => api.updateCatalogCustomer(token!, customer.id, input),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['catalog-customers'] }); onSaved(); },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate({ priceTier, customerCode: customerCode.trim() || null, updatedAt: customer.updated_at });
  }
  return <form className="catalog-customer-editor" onSubmit={submit}>
    <h3>Configurar {customer.full_name}</h3>
    <p>{customer.customer_name ? `Vínculo atual: ${customer.customer_code} — ${customer.customer_name}` : 'Cadastro aguardando identificação no CRM.'}</p>
    <label>Tabela de preços
      <select value={priceTier} onChange={event => setPriceTier(Number(event.target.value) as CatalogCustomer['price_tier'])}>
        {[5, 4, 3, 2, 1].map(tier => <option key={tier} value={tier}>Mais {tier}{tier === 5 ? ' (padrão)' : ''}</option>)}
      </select>
    </label>
    <label>Código do cliente / CL (opcional)
      <input value={customerCode} onChange={event => setCustomerCode(event.target.value.toUpperCase())} placeholder="Ex.: CL1234" maxLength={40} />
    </label>
    <p className="muted">O CL deve existir no CRM. A tabela vale para esta conta e pode ser alterada novamente a qualquer momento. Itens sem preço nessa tabela mantêm o preço padrão.</p>
    {mutation.isError && <p role="alert" className="inline-error">{mutation.error.message}</p>}
    <div className="catalog-customer-actions">
      <button className="primary-button" disabled={mutation.isPending}>{mutation.isPending ? 'Salvando...' : 'Salvar configuração'}</button>
      <button type="button" className="secondary-button" disabled={mutation.isPending} onClick={onClose}>Cancelar</button>
    </div>
  </form>;
}

export function CatalogCustomersPage() {
  const { token, user } = useAuth();
  const { canAccess } = usePermissions();
  const [search, setSearch] = useState('');
  const [unlinked, setUnlinked] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<CatalogCustomer | null>(null);
  const [saved, setSaved] = useState(false);
  const canManage = canAccess('commercial.manage') && (user?.role === 'ADMIN' || user?.role === 'MANAGER');
  const query = useQuery({ queryKey: ['catalog-customers', search, unlinked, page],
    queryFn: () => api.catalogCustomers(token!, { search, unlinked, page }), enabled: Boolean(token), refetchInterval: 30_000 });
  return <div className="page-stack catalog-customers-page">
    <section className="panel">
      <div className="panel-header"><div><p className="eyebrow">Clientes · Orçamento Fácil</p><h2 className="premium-header-title">Cadastros e tabelas de preços</h2></div>
        <button type="button" className="secondary-button" disabled={query.isFetching} onClick={() => void query.refetch()}>Atualizar lista</button>
      </div>
      <p>Quem se cadastra no Orçamento Fácil aparece aqui, inicialmente na tabela Mais 5. Identifique o cliente, vincule seu CL e escolha a tabela que ele verá ao entrar.</p>
      <p className="muted">As alterações chegam ao catálogo em até 30 segundos ou ao voltar para a janela. Visitantes continuam consultando normalmente.</p>
      <div className="catalog-customer-filters">
        <label>Buscar cadastro<input type="search" value={search} maxLength={120} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Nome, loja, e-mail, telefone ou CL" /></label>
        <label className="catalog-customer-checkbox"><input type="checkbox" checked={unlinked} onChange={event => { setUnlinked(event.target.checked); setPage(1); }} />Somente sem CL</label>
      </div>
      {saved && <p role="status" className="success-text">Configuração salva. A conta usará a tabela escolhida no próximo acesso ou atualização automática.</p>}
      {editing && <CustomerEditor key={editing.id} customer={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setSaved(true); }} />}
      {query.isLoading && <p role="status">Carregando cadastros...</p>}
      {query.isError && <p role="alert" className="inline-error">{query.error.message}</p>}
      {query.data && <>
        <p>{query.data.total} cadastro(s) encontrado(s)</p>
        <div className="catalog-customer-table-wrap"><table className="catalog-customer-table">
          <thead><tr><th>Cliente</th><th>Contato</th><th>Localização</th><th>CL vinculado</th><th>Tabela</th><th>Cadastro</th>{canManage && <th>Ações</th>}</tr></thead>
          <tbody>{query.data.items.map(customer => <tr key={customer.id}>
            <td><strong>{customer.full_name}</strong><br />{customer.company || '—'}</td>
            <td>{customer.email || 'Sem e-mail'}{customer.email && <small>{customer.email_verified ? 'E-mail confirmado' : 'E-mail não confirmado'}</small>}
              <br />{customer.phone || 'Sem telefone'}{customer.phone && <small>{customer.phone_verified ? 'Telefone confirmado' : 'Telefone informado, não verificado'}</small>}</td>
            <td>{[customer.city, customer.state].filter(Boolean).join(' / ') || 'Não informada'}<small>{customer.address}</small></td>
            <td>{customer.customer_code || 'Aguardando vínculo'}<small>{customer.customer_name}</small></td>
            <td>Mais {customer.price_tier}</td>
            <td>{new Date(customer.created_at).toLocaleDateString('pt-BR')}</td>
            {canManage && <td><button type="button" className="secondary-button" onClick={() => { setEditing(customer); setSaved(false); }}>Configurar</button></td>}
          </tr>)}</tbody>
        </table></div>
        {!query.data.items.length && <p>Nenhum cadastro encontrado.</p>}
        <div className="catalog-customer-actions">
          <button className="secondary-button" disabled={page === 1 || query.isFetching} onClick={() => setPage(page - 1)}>Anterior</button>
          <span>Página {page}</span>
          <button className="secondary-button" disabled={page * query.data.pageSize >= query.data.total || query.isFetching} onClick={() => setPage(page + 1)}>Próxima</button>
        </div>
      </>}
    </section>
  </div>;
}
