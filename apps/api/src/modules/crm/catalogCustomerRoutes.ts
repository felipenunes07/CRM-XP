import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/client.js';
import { HttpError } from '../../lib/httpError.js';
import { requirePermission, requireRole } from '../platform/authMiddleware.js';
import { deleteCatalogCustomer, findCatalogCustomerMatches, listCatalogCustomers, updateCatalogCustomer } from './catalogCustomerService.js';
import { catalogSeparationRoutes } from './catalogSeparationRoutes.js';
import { catalogCampaignAdminRoutes } from './catalogCampaignAdmin.js';
import { catalogLoyaltyRules, getCatalogLoyaltySettings, previewCatalogLoyalty, setCatalogLoyaltySettings } from './catalogLoyaltyService.js';

export const catalogCustomerRoutes = Router();
catalogCustomerRoutes.use(requirePermission('commercial.customers.view'));
const canManageCatalog = [requirePermission('commercial.manage'), requireRole(['ADMIN', 'MANAGER'])];
catalogCustomerRoutes.use('/separation', catalogSeparationRoutes);
catalogCustomerRoutes.use('/campaigns', catalogCampaignAdminRoutes);

catalogCustomerRoutes.get('/loyalty', async (_request, response, next) => {
  try { response.json(await getCatalogLoyaltySettings()); } catch (error) { next(error); }
});
catalogCustomerRoutes.put('/loyalty', ...canManageCatalog, async (request, response, next) => {
  try {
    const { rules, revision } = z.object({
      rules: catalogLoyaltyRules, revision: z.number().int().min(0).max(2_147_483_646),
    }).strict().parse(request.body);
    if (rules.enabled) throw new HttpError(400, 'A fidelidade automática está desativada.');
    response.json(await setCatalogLoyaltySettings(rules, revision, request.user!.id));
  } catch (error) { next(error); }
});
catalogCustomerRoutes.post('/loyalty/preview', ...canManageCatalog, async (request, response, next) => {
  try {
    const { rules, customerId } = z.object({ rules: catalogLoyaltyRules, customerId: z.string().uuid() }).strict().parse(request.body);
    const { rows: [customer] } = await pool.query<{ id: string; code: string }>(
      'SELECT id, customer_code AS code FROM customers WHERE id = $1 AND customer_code IS NOT NULL', [customerId],
    );
    if (!customer) throw new HttpError(404, 'Cliente não encontrado no CRM.');
    response.json(await previewCatalogLoyalty(customer, rules));
  } catch (error) { next(error); }
});
catalogCustomerRoutes.get('/', async (request, response, next) => {
  try {
    const input = z.object({ search: z.string().max(120).default(''), unlinked: z.enum(['true', 'false']).default('false'),
      table: z.enum(['5', '4', '3', '2', '1', '0', '-1', '-2', '3%', '5%']).optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1) }).parse(request.query);
    response.json(await listCatalogCustomers({ ...input, unlinked: input.unlinked === 'true' }));
  } catch (error) { next(error); }
});
catalogCustomerRoutes.get('/matches', ...canManageCatalog, async (request, response, next) => {
  try {
    const search = z.string().trim().max(120).default('').parse(request.query.search);
    response.json(await findCatalogCustomerMatches(search));
  } catch (error) { next(error); }
});
catalogCustomerRoutes.patch('/:id', ...canManageCatalog, async (request, response, next) => {
  try {
    const id = z.string().uuid().parse(request.params.id);
    const input = z.object({ priceTier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
      priceColumn: z.enum(['0', '-1', '-2', '3%', '5%']).nullable().optional(),
      customerCode: z.string().trim().max(40).regex(/^[A-Za-z0-9 -]*$/).nullable(),
      updatedAt: z.string().datetime({ offset: true }), confirmContact: z.boolean().optional(),
      pricingMode: z.literal('manual').optional(),
    }).strict().refine(value => !value.priceColumn || value.priceTier === 5, {
      path: ['priceTier'], message: 'Selecione apenas uma coluna de preço.',
    }).parse(request.body);
    response.json(await updateCatalogCustomer(id, input, request.user!.id));
  } catch (error) { next(error); }
});

catalogCustomerRoutes.delete('/:id', ...canManageCatalog, async (request, response, next) => {
  try {
    const id = z.string().uuid().parse(request.params.id);
    const { updatedAt } = z.object({ updatedAt: z.string().datetime({ offset: true }) }).strict().parse(request.body);
    await deleteCatalogCustomer(id, updatedAt);
    response.sendStatus(204);
  } catch (error) { next(error); }
});
