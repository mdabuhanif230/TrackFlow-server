import { Router } from 'express';
import {
  addRouteStop,
  createRoute,
  getRoute,
  listRoutes,
  reorderRouteStops,
  updateRouteStopStatus,
} from '../controllers/route.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  addRouteStopBodySchema,
  createRouteBodySchema,
  listRoutesQuerySchema,
  reorderRouteStopsBodySchema,
  routeIdParamSchema,
  routeStopParamSchema,
  updateRouteStopStatusBodySchema,
} from '../validators/route.validator.js';

const router = Router();

const ROUTE_VIEW_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.DELIVERY_AGENT,
];

const ROUTE_MANAGE_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
];

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(...ROUTE_VIEW_ROLES),
  validate({ query: listRoutesQuerySchema }),
  listRoutes
);

router.post(
  '/',
  authorizeRoles(...ROUTE_MANAGE_ROLES),
  validate({ body: createRouteBodySchema }),
  createRoute
);

router.get(
  '/:id',
  authorizeRoles(...ROUTE_VIEW_ROLES),
  validate({ params: routeIdParamSchema }),
  getRoute
);

router.post(
  '/:id/stops',
  authorizeRoles(...ROUTE_MANAGE_ROLES),
  validate({ params: routeIdParamSchema, body: addRouteStopBodySchema }),
  addRouteStop
);

router.patch(
  '/:id/stops/reorder',
  authorizeRoles(...ROUTE_MANAGE_ROLES),
  validate({ params: routeIdParamSchema, body: reorderRouteStopsBodySchema }),
  reorderRouteStops
);

router.patch(
  '/:id/stops/:stopId/status',
  authorizeRoles(...ROUTE_VIEW_ROLES),
  validate({ params: routeStopParamSchema, body: updateRouteStopStatusBodySchema }),
  updateRouteStopStatus
);

export default router;
