import { Router } from 'express';
import {
  completeDelivery,
  failDelivery,
  getOperationsSummary,
  getPodFile,
  listDeliveries,
  rescheduleDelivery,
  returnDelivery,
  startDelivery,
} from '../controllers/delivery.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  completeDeliveryBodySchema,
  failDeliveryBodySchema,
  listDeliveriesQuerySchema,
  rescheduleDeliveryBodySchema,
  returnDeliveryBodySchema,
  shipmentIdDeliveryParamSchema,
  startDeliveryBodySchema,
} from '../validators/delivery.validator.js';

const router = Router();

const DELIVERY_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.DELIVERY_AGENT,
];

const OPS_SUMMARY_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.WAREHOUSE_MANAGER,
  ROLES.DELIVERY_AGENT,
];

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(...DELIVERY_ROLES),
  validate({ query: listDeliveriesQuerySchema }),
  listDeliveries
);

router.get(
  '/operations-summary',
  authorizeRoles(...OPS_SUMMARY_ROLES),
  getOperationsSummary
);

router.post(
  '/:shipmentId/start',
  authorizeRoles(...DELIVERY_ROLES),
  validate({ params: shipmentIdDeliveryParamSchema, body: startDeliveryBodySchema }),
  startDelivery
);

router.post(
  '/:shipmentId/complete',
  authorizeRoles(...DELIVERY_ROLES),
  validate({ params: shipmentIdDeliveryParamSchema, body: completeDeliveryBodySchema }),
  completeDelivery
);

router.post(
  '/:shipmentId/fail',
  authorizeRoles(...DELIVERY_ROLES),
  validate({ params: shipmentIdDeliveryParamSchema, body: failDeliveryBodySchema }),
  failDelivery
);

router.post(
  '/:shipmentId/reschedule',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.DELIVERY_AGENT),
  validate({ params: shipmentIdDeliveryParamSchema, body: rescheduleDeliveryBodySchema }),
  rescheduleDelivery
);

router.post(
  '/:shipmentId/return',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.WAREHOUSE_MANAGER),
  validate({ params: shipmentIdDeliveryParamSchema, body: returnDeliveryBodySchema }),
  returnDelivery
);

router.get(
  '/:shipmentId/pod-file',
  authorizeRoles(...DELIVERY_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ params: shipmentIdDeliveryParamSchema }),
  getPodFile
);

export default router;
