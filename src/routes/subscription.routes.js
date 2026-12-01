import { Router } from 'express';
import {
  assignCompanySubscription,
  cancelCurrentSubscription,
  changeCurrentSubscription,
  createPlan,
  getAdminOverview,
  getCompanySubscriptionByAdmin,
  getCurrentSubscription,
  listPlans,
  updatePlan,
} from '../controllers/subscription.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  assignSubscriptionBodySchema,
  cancelSubscriptionBodySchema,
  changeSubscriptionBodySchema,
  companyIdParamSchema,
  createPlanBodySchema,
  planIdParamSchema,
  updatePlanBodySchema,
} from '../validators/subscription.validator.js';

const router = Router();

router.use(authenticate);

// Plans catalog (all authenticated users can view; Super Admin manages)
router.get('/plans', listPlans);
router.post(
  '/plans',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ body: createPlanBodySchema }),
  createPlan
);
router.patch(
  '/plans/:id',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ params: planIdParamSchema, body: updatePlanBodySchema }),
  updatePlan
);

// Super Admin SaaS Governance
router.get('/admin/overview', authorizeRoles(ROLES.SUPER_ADMIN), getAdminOverview);
router.get(
  '/admin/companies/:companyId',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ params: companyIdParamSchema }),
  getCompanySubscriptionByAdmin
);
router.patch(
  '/admin/companies/:companyId',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ params: companyIdParamSchema, body: assignSubscriptionBodySchema }),
  assignCompanySubscription
);

// Company Admin Self-Service Subscription
router.use(enforceTenantScope);
router.get(
  '/current',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  getCurrentSubscription
);
router.post(
  '/current/change',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ body: changeSubscriptionBodySchema }),
  changeCurrentSubscription
);
router.post(
  '/current/cancel',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ body: cancelSubscriptionBodySchema }),
  cancelCurrentSubscription
);

export default router;
