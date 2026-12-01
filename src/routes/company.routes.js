import { Router } from 'express';
import {
  createCompany,
  getCompany,
  getCurrentCompany,
  listCompanies,
  updateCompany,
  updateCompanyStatus,
  updateCurrentCompany,
} from '../controllers/company.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import {
  companyIdParamSchema,
  createCompanyBodySchema,
  listCompaniesQuerySchema,
  updateCompanyBodySchema,
  updateCompanyStatusBodySchema,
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

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ query: listCompaniesQuerySchema }),
  listCompanies
);

router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ body: createCompanyBodySchema }),
  createCompany
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: companyIdParamSchema }),
  getCompany
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ params: companyIdParamSchema, body: updateCompanyBodySchema }),
  updateCompany
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.SUPER_ADMIN),
  validate({ params: companyIdParamSchema, body: updateCompanyStatusBodySchema }),
  updateCompanyStatus
);

export default router;
