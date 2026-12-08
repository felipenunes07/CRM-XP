import { Router } from 'express';
import { HttpError } from '../../lib/httpError.js';
import { getCatalogAccountOrders, getCatalogAccountProfile } from './catalogCustomerService.js';
import { catalogCouponRoutes } from './catalogCouponRoutes.js';

const catalogOrigins = new Set([
  'https://www.xpfactory.com.br',
  'https://xpfactory.com.br',
  'https://orcamento-rapido-catalogo-xp.vercel.app',
]);

export function isCatalogAccountOrigin(origin?: string) {
  return origin === undefined || catalogOrigins.has(origin);
}

export const catalogAccountRoutes = Router();
catalogAccountRoutes.use((_request, response, next) => {
  response.set('Cache-Control', 'private, no-store');
  next();
});

function accountRead(reader: typeof getCatalogAccountProfile | typeof getCatalogAccountOrders) {
  const handler: import('express').RequestHandler = async (request, response, next) => {
    try {
      if (!isCatalogAccountOrigin(request.get('Origin'))) {
        throw new HttpError(403, 'Origem não autorizada para o catálogo.');
      }
      if (Object.keys(request.query).length) throw new HttpError(400, 'Parâmetros inválidos.');
      const token = /^Bearer (\S+)$/i.exec(request.get('Authorization') || '')?.[1] || '';
      response.json(await reader(token));
    } catch (error) {
      next(error instanceof HttpError ? error : new HttpError(503, 'Não foi possível consultar sua conta agora.'));
    }
  };
  return handler;
}

catalogAccountRoutes.get('/profile', accountRead(getCatalogAccountProfile));
catalogAccountRoutes.get('/orders', accountRead(getCatalogAccountOrders));
catalogAccountRoutes.use('/coupons', (req, _res, next) => {
  if (!isCatalogAccountOrigin(req.get('Origin'))) return next(new HttpError(403, 'Origem não autorizada para o catálogo.'));
  next();
}, catalogCouponRoutes);
