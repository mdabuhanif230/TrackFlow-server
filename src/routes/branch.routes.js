import { Router } from 'express';
import {
  assignBranchUsers,
  createBranch,
  deleteBranch,
  getBranch,
  listBranches,
  updateBranch,
  updateBranchStatus,
} from '../controllers/branch.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import {
  assignBranchUsersBodySchema,
  branchIdParamSchema,
  createBranchBodySchema,
  listBranchesQuerySchema,
  updateBranchBodySchema,
  updateBranchStatusBodySchema,
} from '../validators/branch.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ query: listBranchesQuerySchema }),
  listBranches
);

router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ body: createBranchBodySchema }),
  createBranch
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES),
  validate({ params: branchIdParamSchema }),
  getBranch
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: branchIdParamSchema, body: updateBranchBodySchema }),
  updateBranch
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: branchIdParamSchema, body: updateBranchStatusBodySchema }),
  updateBranchStatus
);

router.patch(
  '/:id/assignments',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: branchIdParamSchema, body: assignBranchUsersBodySchema }),
  assignBranchUsers
);

router.delete(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: branchIdParamSchema }),
  deleteBranch
);

export default router;
