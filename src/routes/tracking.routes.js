import { Router } from 'express';
import {
  getInternalTracking,
  getPublicTracking,
  updateTrackingLocation,
} from '../controllers/tracking.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { trackingLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import { trackingNumberParamSchema } from '../validators/shipment.validator.js';
import { updateTrackingLocationBodySchema } from '../validators/tracking.validator.js';

const router = Router();

router.get(
  '/internal/:trackingNumber',
  authenticate,
  enforceTenantScope,
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ params: trackingNumberParamSchema }),
  getInternalTracking
);

router.post(
  '/:trackingNumber/location',
  authenticate,
  enforceTenantScope,
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.WAREHOUSE_MANAGER,
    ROLES.DELIVERY_AGENT
  ),
  validate({ params: trackingNumberParamSchema, body: updateTrackingLocationBodySchema }),
  updateTrackingLocation
);

router.get(
  '/:trackingNumber',
  trackingLimiter,
  validate({ params: trackingNumberParamSchema }),
  getPublicTracking
);

export default router;
