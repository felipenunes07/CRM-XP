import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../lib/httpError.js';
import { catalogCouponRoutes } from './catalogCouponRoutes.js';

const f = vi.hoisted(() => ({ query: vi.fn(), quote: vi.fn(), sheet: vi.fn() }));
vi.mock('../../db/client.js', () => ({ pool: { query: f.query } }));
vi.mock('../../lib/env.js', () => ({ env: { JWT_SECRET: 'isolated-test-only' } }));
vi.mock('./catalogCustomerService.js', () => ({
  authenticatedCatalogAccount: async (accountId: string) => ({
    account: { id: accountId, price_tier: 5, full_name: 'Teste' },
    client: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: f.quote }) }) }) },
  }),
}));
vi.mock('./catalogCouponPricing.js', async original => ({
  ...await original<typeof import('./catalogCouponPricing.js')>(), loadCouponSheet: f.sheet,
}));
const app = express().use(express.json()).use('/coupons', catalogCouponRoutes);
app.use((error: HttpError, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(error.statusCode ?? 500).json({ message: error.message });
});
const items = [{ sku: 'P', quantity: 1 }, { sku: 'R', quantity: 1 }];
const cart = { code: 'LIVE-TESTE', catalog: 'telas', items };
const use = { ...cart, quoteId: 'f0000000-0000-4000-a000-000000000001', quoteNumber: 123,
  expectedDiscountCents: 100, expectedTotalCents: 6900 };
const post = (endpoint: string, account = 'cliente-a') => request(app).post('/coupons/' + endpoint).set('Authorization', 'Bearer ' + account);
async function savedItems() {
  const result = await post('preview').send(cart).expect(200);
  return [
    { ...items[0], couponCode: cart.code, couponProof: result.body.quoteProof, product: { sku:'P', valor:50, promocao:20 } },
    { ...items[1], product: { sku:'R', valor:50, promocao:0 } },
  ];
}
describe('registro de uso do cupom', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    f.sheet.mockResolvedValue('SKU,MODELO,VALOR,Ativo,Promoção,4\nP,Peça P,50,S,20,49\nR,Peça R,50,S,,49');
    f.query.mockImplementation(async (sql: string) => ({ rows: sql.includes('INSERT INTO') ? [{id:'uso-1'}] :
      [{id:'c1', name:'Live', code:cart.code, revision:1, benefit_type:'table', benefit_value:'4'}] }));
  });
  it('confere orçamento persistido antes de registrar e vincula o registro à conta autenticada', async () => {
    f.quote.mockResolvedValue({ data:{ numero:123,total:69,items:await savedItems() } });
    await post('use','cliente-b').send(use).expect(409);
    expect(f.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO'))).toHaveLength(0);
    const { body } = await post('use').send(use).expect(200);
    expect(body).toMatchObject({ useId:'uso-1',totalCents:6900,discountCents:100 });
  });
  it('recusa um valor adulterado mesmo quando os subtotais das peças se compensam', async () => {
    const lines = await savedItems();
    lines[0]!.product.promocao = 19;
    lines[1]!.product.valor = 51;
    f.quote.mockResolvedValue({ data:{ numero:123,total:69,items:lines } });
    await post('use').send(use).expect(409);
    expect(f.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO'))).toHaveLength(0);
  });
  it('exige que o orçamento exista e recusa um total vencido', async () => {
    f.quote.mockResolvedValue({ data:null });
    await post('use').send(use).expect(409);
    await post('use').send({ ...use, expectedTotalCents: 5900 }).expect(409);
    expect(f.quote).toHaveBeenCalledTimes(1);
  });
});
