import { Router } from 'express';
import { z } from 'zod';
import {
  getDeliveryAnalytics,
  getFinancialAnalytics,
  getFleetAnalytics,
  getOverview,
  getPlatformStats,
  getShipmentAnalytics,
  getWarehouseAnalytics,
} from '../controllers/analytics.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ALL_ROLES, ROLES } from '../constants/roles.js';

const router = Router();

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

const analyticsFilterQuerySchema = z.object({
  preset: z
    .enum([
      'today',
      'yesterday',
      'last_7_days',
      'last_30_days',
      'this_month',
      'previous_month',
      'custom',
    ])
    .optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  branchId: objectIdString.optional(),
  warehouseId: objectIdString.optional(),
  status: z.string().trim().max(40).optional(),
  deliveryAgentId: objectIdString.optional(),
  companyId: objectIdString.optional(),
});

router.use(authenticate, enforceTenantScope);

router.get('/overview', authorizeRoles(...ALL_ROLES), getOverview);
router.get('/platform', authorizeRoles(ROLES.SUPER_ADMIN), getPlatformStats);

router.get(
  '/shipments',
  authorizeRoles(...ALL_ROLES),
  validate({ query: analyticsFilterQuerySchema }),
  getShipmentAnalytics
);

router.get(
  '/deliveries',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.DELIVERY_AGENT
  ),
  validate({ query: analyticsFilterQuerySchema }),
  getDeliveryAnalytics
);

router.get(
  '/warehouses',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.WAREHOUSE_MANAGER
  ),
  validate({ query: analyticsFilterQuerySchema }),
  getWarehouseAnalytics
);

router.get(
  '/financial',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.BUSINESS_CUSTOMER
  ),
  validate({ query: analyticsFilterQuerySchema }),
  getFinancialAnalytics
);

router.get(
  '/fleet',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ query: analyticsFilterQuerySchema }),
  getFleetAnalytics
);

export default router;
