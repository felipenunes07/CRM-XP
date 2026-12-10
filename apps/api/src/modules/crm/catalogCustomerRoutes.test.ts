import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { HttpError } from '../../lib/httpError.js';
const mocks = vi.hoisted(() => ({ remove: vi.fn(), list: vi.fn(), matches: vi.fn(), update: vi.fn(), verify: vi.fn(), profile: vi.fn(), orders: vi.fn(), query: vi.fn() }));
vi.mock('./catalogCustomerService.js', () => ({
  deleteCatalogCustomer: mocks.remove, listCatalogCustomers: mocks.list, findCatalogCustomerMatches: mocks.matches, updateCatalogCustomer: mocks.update,
  getCatalogAccountProfile: mocks.profile, getCatalogAccountOrders: mocks.orders,
}));
vi.mock('../../db/client.js', () => ({ pool: { query: mocks.query } }));
vi.mock('../../lib/env.js', () => ({ env: { JWT_SECRET: 'isolated-catalog-route-test' } }));
vi.mock('../platform/authService.js', () => ({ verifyToken: mocks.verify }));
import { requireAuth } from '../platform/authMiddleware.js';
import { catalogCustomerRoutes } from './catalogCustomerRoutes.js';
import { catalogAccountRoutes } from './catalogAccountRoutes.js';

const id = 'da940d63-29ca-4710-9a2e-7eb409944b27';
const input = { priceTier: 3, customerCode: 'CL123', updatedAt: '2026-12-07T20:00:00.000Z' };
function app() {
  const server = express(); server.use(express.json());
  server.use('/api/catalog-account', catalogAccountRoutes);
  server.use('/api/catalog-customers', requireAuth, catalogCustomerRoutes);
  server.use((error: unknown, _req: unknown, res: express.Response, _next: unknown) => {
    res.status(error instanceof z.ZodError ? 400 : error instanceof HttpError ? error.statusCode : 500).json({ message: String(error) });
  });
  return server;
}
describe('cadastros do catálogo: autenticação, autorização e validação', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.verify.mockResolvedValue({ id: 'staff-1', role: 'ADMIN', permissions: ['commercial.customers.view', 'commercial.manage'] });
    mocks.list.mockResolvedValue({ items: [], total: 0 }); mocks.update.mockResolvedValue({ id, price_tier: 3 });
  });
  it('bloqueia visitantes e não consulta cadastros', async () => {
    expect((await request(app()).get('/api/catalog-customers')).status).toBe(401);
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it('bloqueia conta sem permissão de leitura', async () => {
    mocks.verify.mockResolvedValue({ id: 'customer', role: 'SELLER', permissions: [] });
    expect((await request(app()).get('/api/catalog-customers').auth('token', { type: 'bearer' })).status).toBe(403);
  });
  it('permite consultar separação mas exige acesso operacional para mover um pedido', async () => {
    mocks.verify.mockResolvedValue({ id, permissions: ['commercial.customers.view'] });
    mocks.query.mockResolvedValue({ rows: [] });
    const url = '/api/catalog-customers/separation';
    const result = await request(app()).get(url).auth('token', { type: 'bearer' });
    expect(result.body).toEqual({ cards: [], counts: { new: 0, picking: 0, done: 0 } });
    expect((await request(app()).patch(url+'/'+id).auth('token', {type:'bearer'}).send({stage:'done',revision:0})).status).toBe(403);
    mocks.verify.mockResolvedValue({ id, permissions: ['commercial.customers.view','catalog.separation.manage'] });
    mocks.query.mockResolvedValue({ rowCount: 0 });
    expect((await request(app()).patch(url+'/'+id).auth('token', {type:'bearer'}).send({stage:'done',revision:0})).status).toBe(409);
  });
  it('lista cadastros com paginação e filtro de vínculo', async () => {
    expect((await request(app()).get('/api/catalog-customers?unlinked=true&page=2&search=Maria').auth('token', { type: 'bearer' })).status).toBe(200);
    expect(mocks.list).toHaveBeenCalledWith({ page: 2, search: 'Maria', unlinked: true });
  });
  it('leitura não concede alteração de tabela', async () => {
    mocks.verify.mockResolvedValue({ id: 'staff', role: 'ADMIN', permissions: ['commercial.customers.view'] });
    expect((await request(app()).patch(`/api/catalog-customers/${id}`).auth('token', { type: 'bearer' }).send(input)).status).toBe(403);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('vendedor não altera preços mesmo com permissão comercial', async () => {
    mocks.verify.mockResolvedValue({ id: 'staff', role: 'SELLER', permissions: ['commercial.customers.view', 'commercial.manage'] });
    expect((await request(app()).patch(`/api/catalog-customers/${id}`).auth('token', { type: 'bearer' }).send(input)).status).toBe(403);
  });
  it('rejeita tabela fora de 1..5 e campos de auditoria forjados', async () => {
    for (const body of [{ ...input, priceTier: 0 }, { ...input, priceTier: 6 }, { ...input, updatedBy: 'other' }]) {
      expect((await request(app()).patch(`/api/catalog-customers/${id}`).auth('token', { type: 'bearer' }).send(body)).status).toBe(400);
    }
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('retorna os cadastros vinculáveis de uma busca da equipe', async () => {
    mocks.matches.mockResolvedValue([{ id, code: 'CL123', name: 'Loja Maria' }]);
    const result = await request(app()).get('/api/catalog-customers/matches?search=CL123').auth('token', { type: 'bearer' });
    expect(result.status).toBe(200);
    expect(result.body).toEqual([{ id, code: 'CL123', name: 'Loja Maria' }]);
  });
  it('oferece clientes antes de digitar e exige acesso de gestão', async () => {
    expect((await request(app()).get('/api/catalog-customers/matches').auth('token', { type: 'bearer' })).status).toBe(200);
    mocks.verify.mockResolvedValue({ id: 'readonly', role: 'ADMIN', permissions: ['commercial.customers.view'] });
    expect((await request(app()).get('/api/catalog-customers/matches?search=CL123').auth('token', { type: 'bearer' })).status).toBe(403);
  });
  it('envia a identidade autenticada do operador ao salvar', async () => {
    expect((await request(app()).patch(`/api/catalog-customers/${id}`).auth('token', { type: 'bearer' }).send(input)).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(id, input, 'staff-1');
  });
  it('não permite alterar regras com acesso de consulta', async () => {
    mocks.verify.mockResolvedValue({ id: 'readonly', role: 'ADMIN', permissions: ['commercial.customers.view'] });
    const body = { rules: { enabled: false, thresholds: [], periodDays: null }, revision: 0 };
    expect((await request(app()).put('/api/catalog-customers/loyalty').auth('token', { type: 'bearer' }).send(body)).status).toBe(403);
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it('exige gestão comercial para criar, ativar e atribuir vendas a uma campanha', async () => {
    mocks.verify.mockResolvedValue({ id: 'readonly', role: 'ADMIN', permissions: ['commercial.customers.view'] });
    const browser = request(app());
    for (const path of ['', `/${id}/activate`, `/${id}/uses/${id}/order`]) {
      const result = await browser.post('/api/catalog-customers/campaigns' + path).auth('token', { type: 'bearer' }).send({});
      expect(result.status).toBe(403);
    }
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it('impede ativação de rascunhos sem benefício e com validade encerrada', async () => {
    const path = `/api/catalog-customers/campaigns/${id}/activate`;
    for (const config of [{ benefitType: null, benefitValue: null, startsAt: null, endsAt: null },
      { benefitType: 'table', benefitValue: '3%', startsAt: '2020-01-01T00:00:00Z', endsAt: '2020-02-01T00:00:00Z' }]) {
      mocks.query.mockClear().mockResolvedValue({ rows: [{ id, status: 'draft', revision: 0, ...config }] });
      expect((await request(app()).post(path).auth('token', { type: 'bearer' }).send({ revision: 0 })).status).toBe(400);
      expect(mocks.query).toHaveBeenCalledTimes(1);
    }
  });
  it('aceita apenas rascunho sem tabela ou uma das nove colunas diferenciadas', async () => {
    const path = '/api/catalog-customers/campaigns';
    const browser = request(app());
    const base = { name: 'Campanha de teste', code: 'TESTE' };
    for (const value of [null, '0', '1', '2', '3', '4', '-1', '-2', '3%', '5%']) {
      mocks.query.mockResolvedValue({rows: [{id}]});
      const fields = { benefitType: value ? 'table' : null, benefitValue: value };
      expect((await browser.post(path).auth('token', { type: 'bearer' }).send({ ...base, ...fields })).status).toBe(201);
      expect(mocks.query.mock.lastCall?.[1].slice(2,4)).toEqual([fields.benefitType,value]);
    }
    mocks.query.mockClear();
    for (const [benefitType, benefitValue] of [['fixed','25'],['percent','20'],['table','20%'],['table','5'],['table',null],[null,'3%']]) {
      const input = { ...base, benefitType, benefitValue };
      expect((await browser.post(path).auth('token', { type: 'bearer' }).send(input)).status).toBe(400);
      expect((await browser.patch(`${path}/${id}`).auth('token', { type: 'bearer' }).send({ ...input, revision: 0 })).status).toBe(400);
    }
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it('salva cada coluna especial e rejeita combinações ambíguas', async () => {
    for (const priceColumn of ['0', '-1', '-2', '3%', '5%']) {
      const body = { ...input, priceTier: 5, priceColumn, pricingMode: 'manual' };
      expect((await request(app()).patch(`/api/catalog-customers/${id}`).auth('token', { type: 'bearer' }).send(body)).status).toBe(200);
    }
    expect((await request(app()).patch(`/api/catalog-customers/${id}`).auth('token', { type: 'bearer' }).send({ ...input, priceColumn: '3%' })).status).toBe(400);
  });
  it('exclui apenas com permissão de gestão e versão do cadastro', async () => {
    const path = `/api/catalog-customers/${id}`;
    expect((await request(app()).delete(path).auth('token', { type: 'bearer' }).send({})).status).toBe(400);
    expect((await request(app()).delete(path).auth('token', { type: 'bearer' }).send({ updatedAt: input.updatedAt })).status).toBe(204);
    expect(mocks.remove).toHaveBeenCalledWith(id, input.updatedAt);
    mocks.verify.mockResolvedValue({ id: 'staff', role: 'SELLER', permissions: ['commercial.customers.view'] });
    expect((await request(app()).delete(path).auth('token', { type: 'bearer' }).send({ updatedAt: input.updatedAt })).status).toBe(403);
  });
  it('rejeita referência de cliente enviada pelo navegador e mantém o histórico privado', async () => {
    expect((await request(app()).get('/api/catalog-account/orders?customerId=other').auth('customer-token', { type: 'bearer' })).status).toBe(400);
    expect((await request(app()).get('/api/catalog-account/orders').set('Origin', 'https://outro.vercel.app')
      .auth('customer-token', { type: 'bearer' })).status).toBe(403);
    expect(mocks.orders).not.toHaveBeenCalled();
    mocks.orders.mockResolvedValue({ orders: [] });
    const allowed = await request(app()).get('/api/catalog-account/orders')
      .set('Origin', 'https://orcamento-rapido-catalogo-xp.vercel.app').auth('customer-token', { type: 'bearer' });
    expect(allowed.status).toBe(200);
    expect(allowed.headers['cache-control']).toBe('private, no-store');
    expect(mocks.orders).toHaveBeenCalledWith('customer-token');
  });
});
