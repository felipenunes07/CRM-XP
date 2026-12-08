import { Router } from 'express';
import { z } from 'zod';
import { requirePermission, requireRole } from '../platform/authMiddleware.js';
import { findCatalogCustomerMatches, listCatalogCustomers, updateCatalogCustomer } from './catalogCustomerService.js';

export const catalogCustomerRoutes = Router();
catalogCustomerRoutes.use(requirePermission('commercial.customers.view'));
catalogCustomerRoutes.get('/', async (request, response, next) => {
  try {
    const input = z.object({ search: z.string().max(120).default(''), unlinked: z.enum(['true', 'false']).default('false'),
      page: z.coerce.number().int().min(1).max(100000).default(1) }).parse(request.query);
    response.json(await listCatalogCustomers({ ...input, unlinked: input.unlinked === 'true' }));
  } catch (error) { next(error); }
});
catalogCustomerRoutes.get('/matches', requirePermission('commercial.manage'), requireRole(['ADMIN', 'MANAGER']), async (request, response, next) => {
  try {
    const search = z.string().trim().min(2).max(120).parse(request.query.search);
    response.json(await findCatalogCustomerMatches(search));
  } catch (error) { next(error); }
});
catalogCustomerRoutes.patch('/:id', requirePermission('commercial.manage'), requireRole(['ADMIN', 'MANAGER']), async (request, response, next) => {
  try {
    const id = z.string().uuid().parse(request.params.id);
    const input = z.object({ priceTier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
      customerCode: z.string().trim().max(40).regex(/^[A-Za-z0-9 -]*$/).nullable(),
      updatedAt: z.string().datetime({ offset: true }), confirmContact: z.boolean().optional() }).strict().parse(request.body);
    response.json(await updateCatalogCustomer(id, input, request.user!.id));
  } catch (error) { next(error); }
});
