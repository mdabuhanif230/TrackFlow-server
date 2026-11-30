import { Router } from 'express';
import {
  getCompany,
  getCurrentCompany,
  listCompanies,
  updateCurrentCompany,
} from '../controllers/company.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import {
  companyIdParamSchema,
  updateCurrentCompanyBodySchema,
} from '../validators/company.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/current',
  authorizeRoles(...TENANT_STAFF_ROLES, ROLES.BUSINESS_CUSTOMER),
  getCurrentCompany
);

router.patch(
  '/current',
  authorizeRoles(ROLES.COMPANY_ADMIN),
  validate({ body: updateCurrentCompanyBodySchema }),
  updateCurrentCompany
);

router.get('/', authorizeRoles(ROLES.SUPER_ADMIN), listCompanies);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: companyIdParamSchema }),
  getCompany
);

export default router;
