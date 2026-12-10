import { useState, type FormEvent } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  returnDeadline,
  type CustomerShipment,
  type CheckedPart,
  type ReturnDetail,
  type ReturnDeadlineRules,
  type ReturnPerson,
  type ReturnPurchase,
} from '@olist-crm/shared';
import { api, request } from '../lib/api';
import { useAuth } from '../hooks/useAuth';
import { usePermissions } from '../hooks/usePermissions';
import './ReturnShipments.css';

const root = '/api/returns/shipments';
const post = <T,>(token: string, path: string, body: object, method = 'POST') =>
  request<T>(root + path, { method, body: JSON.stringify(body) }, token);
export function useReturnDeadlines(token: string) {
  return useQuery({
    queryKey: ['return-deadlines', token],
    queryFn: () => request<ReturnDeadlineRules>(root + '/rules', {}, token),
  });
}
function DeadlineSettings({
  token,
  rules,
}: {
  token: string;
  rules: ReturnDeadlineRules;
}) {
  const cache = useQueryClient();
  const update = useMutation({
    mutationFn: (values: ReturnDeadlineRules) =>
      post<ReturnDeadlineRules>(token, '/rules', values, 'PUT'),
    onSuccess: (r) => cache.setQueryData(['return-deadlines', token], r),
  });
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    update.mutate({
      triageDays: Number(data.get('triage')),
      vvDays: Number(data.get('vv')),
      warrantyDays: data.get('warranty') ? Number(data.get('warranty')) : null,
      weekdays: data.get('unit') === 'weekdays',
      version: rules.version,
    });
  }
  return (
    <details>
      <summary>Configurar prazos</summary>
      <form onSubmit={save}>
        <label>
          Triagem após o recebimento (dias)
          <input
            name="triage"
            type="number"
            min="0"
            max="365"
            defaultValue={rules.triageDays}
            required
          />
        </label>
        <label>
          Retorno VV após a saída física (dias)
          <input
            name="vv"
            type="number"
            min="0"
            max="365"
            defaultValue={rules.vvDays}
            required
          />
        </label>
        <label>
          Garantia após a compra (dias)
          <input
            name="warranty"
            type="number"
            min="0"
            max="3650"
            defaultValue={rules.warrantyDays ?? ''}
            placeholder="Em branco para conferência manual"
          />
        </label>
        <label>
          Contagem
          <select
            aria-label="Contagem"
            name="unit"
            defaultValue={rules.weekdays ? 'weekdays' : 'calendar'}
          >
            <option value="calendar">Dias corridos</option>
            <option value="weekdays">Segunda a sexta-feira</option>
          </select>
        </label>
        <button disabled={update.isPending}>Salvar prazos</button>
        {update.isSuccess && <p role="status">Prazos salvos.</p>}
        {update.isError && <p role="alert">{update.error.message}</p>}
      </form>
    </details>
  );
}

export function ReturnInvitesPage() {
  const { token } = useAuth();
  return token ? (
    <main className="panel">
      <ShipmentInvite token={token} />
    </main>
  ) : null;
}
export function ShipmentInvite({ token }: { token: string }) {
  const [term, setTerm] = useState(''),
    [customer, setCustomer] = useState(''),
    [copied, setCopied] = useState(false);
  const clients = useQuery({
    queryKey: ['invite-customers', token, term],
    queryFn: () =>
      request<Array<{ id: string; code: string; name: string }>>(
        '/api/return-invitations/customers?search=' + encodeURIComponent(term),
        {},
        token,
      ),
    enabled: term.trim().length >= 2,
  });
  const invite = useMutation({
    mutationFn: () =>
      request<{ token: string }>(
        '/api/return-invitations',
        { method: 'POST', body: JSON.stringify({ customerId: customer }) },
        token,
      ),
    onSuccess: () => setCopied(false),
  });
  const link = invite.data
    ? location.origin + '/declarar-troca#' + invite.data.token
    : '';
  return (
    <section className="shipment-panel">
      <h2>Gerar link para uma remessa</h2>
      <label>
        Buscar cliente por nome ou CL
        <input
          disabled={invite.isPending}
          maxLength={150}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setCustomer('');
            invite.reset();
          }}
        />
      </label>
      <label>
        Cliente da remessa
        <select
          disabled={invite.isPending}
          value={customer}
          onChange={(e) => {
            setCustomer(e.target.value);
            invite.reset();
          }}
        >
          <option value="">Escolha o cliente</option>
          {clients.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.name}
            </option>
          ))}
        </select>
      </label>
      {clients.isError && <p role="alert">{clients.error.message}</p>}
      <button
        className="button primary"
        disabled={!customer || invite.isPending}
        onClick={() => invite.mutate()}
      >
        Gerar link
      </button>
      {invite.isError && <p role="alert">{invite.error.message}</p>}
      {link && (
        <>
          <label>
            Link exclusivo desta remessa
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
          <button
            onClick={() =>
              void navigator.clipboard
                .writeText(link)
                .then(() => setCopied(true))
                .catch(() => setCopied(false))
            }
          >
            {copied ? 'Link copiado' : 'Copiar link'}
          </button>
          <small>
            {' '}
            Encaminhe à pessoa selecionada. O link permite consultar as compras
            desse cliente e fazer uma declaração.
          </small>
        </>
      )}
    </section>
  );
}

function ReceiveShipment({
  token,
  s,
  people,
  onOpen,
}: {
  token: string;
  s: CustomerShipment;
  people: ReturnPerson[];
  onOpen: (id: string) => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const receive = useMutation({
    mutationFn: (f: FormData) =>
      api.createReturn(token, {
        requestId,
        shipmentId: s.id,
        customerId: s.customerId,
        technicianId: String(f.get('tech')),
        receivedAt: new Date(String(f.get('arrival'))).toISOString(),
        declaredQuantity: s.lines.reduce((sum, l) => sum + l.quantity, 0),
        receivedQuantity: Number(f.get('count')),
        location: String(f.get('where')),
        volumes: Number(f.get('boxes')),
        notes: '',
      }),
    onSuccess: (d) => onOpen(d.id),
  });
  const now = new Date(),
    local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  return (
    <details>
      <summary>Receber esta caixa</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          receive.mutate(new FormData(e.currentTarget));
        }}
      >
        <label>
          Data de recebimento
          <input
            name="arrival"
            type="datetime-local"
            defaultValue={local}
            required
          />
        </label>
        <label>
          Peças contadas
          <input name="count" type="number" min="1" max="100000" required />
        </label>
        <label>
          Caixas
          <input
            name="boxes"
            type="number"
            min="1"
            max="100000"
            defaultValue="1"
            required
          />
        </label>
        <label>
          Localização da caixa
          <input name="where" maxLength={250} required />
        </label>
        <label>
          Técnico responsável
          <select name="tech" required defaultValue="">
            <option value="">Escolha o técnico</option>
            {people
              .filter((p) => p.canTriage)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <button disabled={receive.isPending}>Confirmar recebimento</button>
        {receive.isError && <p role="alert">{receive.error.message}</p>}
      </form>
    </details>
  );
}
export function ShipmentWorkspace({
  token,
  people,
  onOpen,
}: {
  token: string;
  people: ReturnPerson[];
  onOpen: (id: string) => void;
}) {
  const { canAccess } = usePermissions(),
    [term, setTerm] = useState(''),
    [page, setPage] = useState(1);
  const pending = useQuery({
    queryKey: ['return-shipments', token, term, page],
    queryFn: () =>
      request<CustomerShipment[]>(
        root + '?search=' + encodeURIComponent(term) + '&page=' + page,
        {},
        token,
      ),
    refetchInterval: 30000,
  });
  const rules = useReturnDeadlines(token);
  return (
    <div className="panel shipment-panel">
      {canAccess('returns.invite') && <ShipmentInvite token={token} />}
      <section>
        <h2>Remessas declaradas</h2>
        <label>
          Filtrar por cliente ou CL
          <input
            value={term}
            maxLength={150}
            onChange={(e) => {
              setTerm(e.target.value);
              setPage(1);
            }}
          />
        </label>
        {pending.isFetching && <p role="status">Consultando remessas…</p>}
        {pending.isError && <p role="alert">{pending.error.message}</p>}
        {pending.data?.length === 0 && <p>Nenhuma remessa encontrada.</p>}
        {pending.data?.slice(0, 25).map((s) => (
          <article key={s.id} className="shipment-record">
            <h3>
              {s.customer} · {s.code}
            </h3>
            <p>
              Envio {s.sentOn.split('-').reverse().join('/')} ·{' '}
              {s.lines.reduce((n, l) => n + l.quantity, 0)} peças ·{' '}
              {s.caseId ? 'Recebida' : 'Aguardando a caixa'}
            </p>
            <ul>
              {s.lines.map((l, n) => (
                <li key={n}>
                  {l.quantity} × {l.model} · {l.defect}
                </li>
              ))}
            </ul>
            {s.caseId ? (
              <button onClick={() => onOpen(s.caseId!)}>
                Abrir conferência
              </button>
            ) : (
              canAccess('returns.manage') && (
                <ReceiveShipment
                  token={token}
                  s={s}
                  people={people}
                  onOpen={onOpen}
                />
              )
            )}
          </article>
        ))}
        {page > 1 && (
          <button onClick={() => setPage(page - 1)}>Anterior</button>
        )}
        {(pending.data?.length ?? 0) > 25 && (
          <button onClick={() => setPage(page + 1)}>Próxima</button>
        )}
      </section>
      {canAccess('returns.configure') && rules.data && (
        <DeadlineSettings token={token} rules={rules.data} />
      )}
    </div>
  );
}
function OriginSearch({
  token,
  id,
  onSelect,
}: {
  token: string;
  id: string;
  onSelect: (p: ReturnPurchase) => void;
}) {
  const [term, setTerm] = useState('');
  const query = useQuery({
    queryKey: ['shipment-origin', id, term],
    queryFn: () =>
      request<ReturnPurchase[]>(
        root + '/case/' + id + '/purchases?search=' + encodeURIComponent(term),
        {},
        token,
      ),
    enabled: term.trim().length >= 2,
  });
  return (
    <details>
      <summary>Conferir compra de origem</summary>
      <label>
        Pesquisar pedido, modelo ou SKU
        <input
          value={term}
          maxLength={100}
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      {query.isError && <p role="alert">{query.error.message}</p>}
      {query.data?.length === 0 && <p>Nenhuma compra encontrada.</p>}
      {query.data?.map((p) => (
        <button
          type="button"
          key={[p.order, p.date, p.sku, p.model].join('|')}
          onClick={() => {
            onSelect(p);
            setTerm('');
          }}
        >
          Pedido {p.order} · {p.date} · {p.model}
        </button>
      ))}
    </details>
  );
}
function ShipmentCheck({
  d,
  s,
  token,
  editable,
  onSaved,
}: {
  d: ReturnDetail;
  s: CustomerShipment;
  token: string;
  editable: boolean;
  onSaved: (d: ReturnDetail) => void;
}) {
  const [parts, setParts] = useState<CheckedPart[]>(
    () =>
      s.checked ??
      s.lines.map((l) => ({
        model: l.model,
        quantity: l.quantity,
        note: '',
        vv: false,
        purchase: l.purchase,
      })),
  );
  const [requestId] = useState(() => crypto.randomUUID());
  const cache = useQueryClient(),
    save = useMutation({
      mutationFn: () =>
        post<ReturnDetail>(token, '/case/' + d.id + '/check', {
          requestId,
          version: d.version,
          parts,
        }),
      onSuccess: async (result) => {
        await cache.invalidateQueries({ queryKey: ['case-shipment', d.id] });
        onSaved(result);
      },
    });
  const editing = editable && d.stage === 'triage' && !s.checked;
  const patch = (index: number, edit: Partial<CheckedPart>) =>
    setParts((old) => old.map((p, n) => (n === index ? { ...p, ...edit } : p)));
  return (
    <section className="shipment-panel">
      <h3>Conferência da declaração</h3>
      <p>
        Envio {s.sentOn.split('-').reverse().join('/')} · {d.declaredQuantity}{' '}
        declaradas · {d.receivedQuantity} recebidas
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {s.lines.map((l, n) => {
          const p = (s.checked ?? parts)[n]!,
            origin = p.purchase;
          return (
            <fieldset key={n} className="shipment-part">
              <legend>
                {l.quantity} × {l.model}
              </legend>
              <p>
                Cliente informou: {l.defect}
                {l.lot ? ' · Lote informado: ' + l.lot : ''}
                {l.purchase
                  ? ' · Pedido declarado: ' +
                    l.purchase.order +
                    ' de ' +
                    l.purchase.date
                  : ''}
              </p>
              {origin && (
                <p>
                  Origem selecionada: {origin.order} · {origin.date} ·{' '}
                  {origin.sku}
                  {s.warrantyDays === null
                    ? ''
                    : s.sentOn >
                        returnDeadline(origin.date, s.warrantyDays, s.weekdays)
                      ? ' · Fora da garantia configurada'
                      : ' · Dentro da garantia configurada'}
                </p>
              )}
              {editing ? (
                <>
                  <label>
                    Modelo encontrado
                    <input
                      required
                      value={p.model}
                      onChange={(e) =>
                        patch(n, { model: e.target.value, purchase: null })
                      }
                    />
                  </label>
                  <label>
                    Quantidade encontrada
                    <input
                      type="number"
                      required
                      min="0"
                      max="100000"
                      value={p.quantity}
                      onChange={(e) =>
                        patch(n, { quantity: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    Lote conferido na peça (opcional)
                    <input
                      value={p.lot ?? ''}
                      maxLength={150}
                      onChange={(e) => patch(n, { lot: e.target.value })}
                    />
                  </label>
                  <label>
                    Motivo da divergência
                    <input
                      value={p.note}
                      maxLength={2000}
                      required={
                        p.model !== l.model || p.quantity !== l.quantity
                      }
                      onChange={(e) => patch(n, { note: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>
                      <input
                        type="checkbox"
                        style={{ width: 'auto' }}
                        checked={p.vv}
                        onChange={(e) => patch(n, { vv: e.target.checked })}
                      />{' '}
                      Identificada como VV
                    </span>
                  </label>
                  <OriginSearch
                    id={d.id}
                    token={token}
                    onSelect={(purchase) => patch(n, { purchase })}
                  />
                </>
              ) : (
                s.checked && (
                  <p>
                    Conferido: {p.quantity} × {p.model}
                    {p.vv ? ' · VV' : ''}
                    {p.note ? ' · ' + p.note : ''}
                    {p.lot ? ' · Lote conferido: ' + p.lot : ''}
                  </p>
                )
              )}
            </fieldset>
          );
        })}
        {editing && (
          <>
            <p>
              Use zero para uma peça ausente. Peças que vieram a mais podem ser
              incluídas na folha de testes.
            </p>
            <button className="button primary" disabled={save.isPending}>
              Salvar conferência e preencher a folha
            </button>
          </>
        )}
        {save.isError && <p role="alert">{save.error.message}</p>}
      </form>
    </section>
  );
}
export function CaseShipment(props: {
  d: ReturnDetail;
  token: string;
  editable: boolean;
  onSaved: (d: ReturnDetail) => void;
}) {
  const q = useQuery({
    queryKey: ['case-shipment', props.d.id],
    queryFn: () =>
      request<CustomerShipment | null>(
        root + '/case/' + props.d.id,
        {},
        props.token,
      ),
  });
  if (q.isError) return <p role="alert">{q.error.message}</p>;
  return q.data ? <ShipmentCheck {...props} s={q.data} /> : null;
}
