import { Router } from 'express';
import {
  createCustomer,
  getCustomer,
  listCustomers,
  updateCustomer,
  updateCustomerStatus,
} from '../controllers/customer.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  createCustomerBodySchema,
  customerIdParamSchema,
  listCustomersQuerySchema,
  updateCustomerBodySchema,
  updateCustomerStatusBodySchema,
} from '../validators/customer.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.BUSINESS_CUSTOMER),
  validate({ query: listCustomersQuerySchema }),
  listCustomers
);

router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ body: createCustomerBodySchema }),
  createCustomer
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.BUSINESS_CUSTOMER),
  validate({ params: customerIdParamSchema }),
  getCustomer
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.BUSINESS_CUSTOMER),
  validate({ params: customerIdParamSchema, body: updateCustomerBodySchema }),
  updateCustomer
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: customerIdParamSchema, body: updateCustomerStatusBodySchema }),
  updateCustomerStatus
);

export default router;
