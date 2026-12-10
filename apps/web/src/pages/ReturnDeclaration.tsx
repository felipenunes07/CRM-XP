import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  returnDeadline,
  type DeclaredPart,
  type ReturnDeadlineRules,
  type ReturnPurchase,
} from '@olist-crm/shared';
import { request } from '../lib/api';
import './ReturnShipments.css';

const blank = (): DeclaredPart => ({
  model: '',
  quantity: 1,
  defect: '',
  lot: '',
  purchase: null,
});
const publicPost = <T,>(path: string, data: object) =>
  request<T>('/api/return-declaration/' + path, {
    method: 'POST',
    body: JSON.stringify(data),
  });
function Part({
  part,
  onChange,
  index,
  token,
}: {
  part: DeclaredPart;
  onChange: (p: DeclaredPart) => void;
  index: number;
  token: string;
}) {
  const [term, setTerm] = useState('');
  const matches = useQuery({
    queryKey: ['declared-sale', token, term],
    queryFn: () =>
      publicPost<ReturnPurchase[]>('purchases', { token, search: term }),
    enabled: term.length >= 2,
    retry: false,
  });
  const patch = (p: Partial<DeclaredPart>) => onChange({ ...part, ...p });
  return (
    <fieldset className="shipment-part">
      <legend>Peça {index + 1}</legend>
      <label>
        Modelo
        <input
          required
          maxLength={500}
          value={part.model}
          onChange={(e) => patch({ model: e.target.value, purchase: null })}
        />
      </label>
      <label>
        Quantidade
        <input
          required
          type="number"
          min="1"
          max="100000"
          value={part.quantity || ''}
          onChange={(e) => patch({ quantity: Number(e.target.value) })}
        />
      </label>
      <label>
        Defeito apresentado
        <textarea
          required
          maxLength={2000}
          value={part.defect}
          onChange={(e) => patch({ defect: e.target.value })}
        />
      </label>
      <label>
        Lote indicado na peça (opcional)
        <input
          maxLength={150}
          value={part.lot}
          onChange={(e) => patch({ lot: e.target.value })}
        />
      </label>
      <label>
        Compra de origem (opcional)
        <input
          placeholder="Busque pelo modelo, SKU ou pedido"
          maxLength={100}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      {matches.isFetching && <p role="status">Buscando compras…</p>}
      {matches.isError && <p role="alert">{matches.error.message}</p>}
      {term.length >= 2 && matches.data?.length === 0 && (
        <p>Nenhuma compra encontrada. A equipe poderá conferir a origem.</p>
      )}
      {term.length >= 2 &&
        matches.data?.map((p) => (
          <button
            type="button"
            key={[p.order, p.sku, p.date, p.model].join('|')}
            onClick={() => {
              patch({ purchase: p, model: p.model || part.model });
              setTerm('');
            }}
          >
            Pedido {p.order} · {p.date} · {p.model || p.sku}
          </button>
        ))}
      {part.purchase && (
        <div>
          Pedido {part.purchase.order} · {part.purchase.date}{' '}
          <button type="button" onClick={() => patch({ purchase: null })}>
            Remover compra
          </button>
        </div>
      )}
    </fieldset>
  );
}
export function ReturnDeclaration() {
  const [token] = useState(() => window.location.hash.slice(1));
  const [sentOn, setDay] = useState(() =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(
      new Date(),
    ),
  );
  const [rows, setRows] = useState(() => [
    { id: crypto.randomUUID(), part: blank() },
  ]);
  const info = useQuery({
    queryKey: ['shipment-invitation', token],
    queryFn: () =>
      publicPost<{ submitted: boolean; rules: ReturnDeadlineRules }>('open', {
        token,
      }),
    retry: false,
  });
  const save = useMutation({
    mutationFn: () =>
      publicPost('submit', { token, sentOn, lines: rows.map((r) => r.part) }),
    retry: false,
  });
  const rules = info.data?.rules;
  const expired = rows.filter(
    (r) =>
      r.part.purchase &&
      rules &&
      rules.warrantyDays !== null &&
      sentOn >
        returnDeadline(
          r.part.purchase.date,
          rules.warrantyDays,
          rules.weekdays,
        ),
  );
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  return (
    <main className="shipment-public">
      <header>
        <span>XP Factory · Trocas</span>
        <h1>Declaração de remessa</h1>
      </header>
      {info.isPending ? (
        <p>Carregando…</p>
      ) : info.isError ? (
        <p role="alert">{info.error.message}</p>
      ) : save.isSuccess || info.data.submitted ? (
        <section>
          <h2>Declaração recebida</h2>
          <p>
            A equipe de Trocas já pode conferir esta remessa quando a caixa
            chegar.
          </p>
        </section>
      ) : (
        <form onSubmit={submit}>
          <p>
            Registre as peças que vão nesta caixa. Para outro envio, solicite um
            novo link.
          </p>
          <fieldset disabled={save.isPending}>
            <label>
              Data do envio
              <input
                type="date"
                required
                value={sentOn}
                onChange={(e) => setDay(e.target.value)}
              />
            </label>
            {rows.map((r, n) => (
              <div key={r.id}>
                <Part
                  token={token}
                  index={n}
                  part={r.part}
                  onChange={(part) =>
                    setRows(
                      rows.map((v) => (r.id === v.id ? { ...v, part } : v)),
                    )
                  }
                />
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setRows(rows.filter((v) => v.id !== r.id))}
                  >
                    Remover peça {n + 1}
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              disabled={rows.length >= 100}
              onClick={() =>
                setRows([...rows, { id: crypto.randomUUID(), part: blank() }])
              }
            >
              Adicionar peça
            </button>
            {expired.map((r) => (
              <p role="alert" key={r.id}>
                {r.part.model} · A data do envio ultrapassa a garantia desta
                compra. Fale com a vendedora para revisão.
              </p>
            ))}
            <button className="button primary" disabled={!!expired.length}>
              Enviar declaração
            </button>
          </fieldset>
          {save.isError && <p role="alert">{save.error.message}</p>}
        </form>
      )}
    </main>
  );
}
