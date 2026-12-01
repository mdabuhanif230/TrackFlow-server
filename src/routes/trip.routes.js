import { Router } from 'express';
import {
  addTripShipments,
  assignTrip,
  createTrip,
  getTrip,
  listTrips,
  removeTripShipments,
  updateTripStatus,
} from '../controllers/trip.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  assignTripBodySchema,
  createTripBodySchema,
  listTripsQuerySchema,
  tripIdParamSchema,
  tripShipmentsBodySchema,
  updateTripStatusBodySchema,
} from '../validators/trip.validator.js';

const router = Router();

const TRIP_VIEW_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.DELIVERY_AGENT,
];

const TRIP_MANAGE_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
];

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(...TRIP_VIEW_ROLES),
  validate({ query: listTripsQuerySchema }),
  listTrips
);

router.post(
  '/',
  authorizeRoles(...TRIP_MANAGE_ROLES),
  validate({ body: createTripBodySchema }),
  createTrip
);

router.get(
  '/:id',
  authorizeRoles(...TRIP_VIEW_ROLES),
  validate({ params: tripIdParamSchema }),
  getTrip
);

router.patch(
  '/:id/assign',
  authorizeRoles(...TRIP_MANAGE_ROLES),
  validate({ params: tripIdParamSchema, body: assignTripBodySchema }),
  assignTrip
);

router.post(
  '/:id/shipments',
  authorizeRoles(...TRIP_MANAGE_ROLES),
  validate({ params: tripIdParamSchema, body: tripShipmentsBodySchema }),
  addTripShipments
);

router.delete(
  '/:id/shipments',
  authorizeRoles(...TRIP_MANAGE_ROLES),
  validate({ params: tripIdParamSchema, body: tripShipmentsBodySchema }),
  removeTripShipments
);

router.patch(
  '/:id/status',
  authorizeRoles(...TRIP_VIEW_ROLES),
  validate({ params: tripIdParamSchema, body: updateTripStatusBodySchema }),
  updateTripStatus
);

export default router;
