import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchUrgentShipping } from './catalogUrgentShipping.js';

const { query, quote, send } = vi.hoisted(() => ({
  query: vi.fn(), quote: vi.fn(), send: vi.fn(),
}));
vi.mock('../../db/client.js', () => ({ pool: { query } }));
vi.mock('../../lib/env.js', () => ({ env: {
  WHATSAPP_ATTENDANCE_REPORT_GROUP_JID: '12345@g.us',
  WHATSAPP_ATTENDANCE_REPORT_INSTANCE_ID: 'Lili',
} }));
vi.mock('./offboardingAlertService.js', () => ({ sendToGroup: send }));
vi.mock('./catalogCustomerService.js', () => ({ catalogClient: () => ({
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: quote }) }) }),
}) }));

describe('alerta interno de separação', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    query.mockResolvedValueOnce({ rows: [{ quote_id: 'pedido', quote_number: '123' }] });
    quote.mockResolvedValue({ data: { numero: 123, total: 80, items: [{ quantity: 2 }] } });
  });

  it('ignora referência com número diferente do catálogo', async () => {
    quote.mockResolvedValue({ data: { numero: 456, total: 80, items: [] } });
    await dispatchUrgentShipping();
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("status='invalid'"), ['pedido']);
    expect(send).not.toHaveBeenCalled();
  });

  it('envia somente após conseguir reservar o alerta para o grupo', async () => {
    query.mockResolvedValueOnce({ rowCount: 0 });
    await dispatchUrgentShipping();
    expect(send).not.toHaveBeenCalled();
  });

  it('deixa para conferência quando o provedor falha após o início do envio', async () => {
    query.mockResolvedValueOnce({ rowCount: 1 });
    send.mockRejectedValue(new Error('resposta interrompida'));
    await dispatchUrgentShipping();
    expect(send).toHaveBeenCalledWith('12345@g.us', expect.stringContaining('Orçamento #123'), 'Lili');
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("status='review'"), ['pedido']);
  });
});
