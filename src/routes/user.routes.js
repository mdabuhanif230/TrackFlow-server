import { Router } from 'express';
import {
  createUser,
  getUser,
  listUsers,
  updateUser,
  updateUserStatus,
} from '../controllers/user.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  createUserBodySchema,
  listUsersQuerySchema,
  updateUserBodySchema,
  updateUserStatusBodySchema,
  userIdParamSchema,
} from '../validators/user.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ query: listUsersQuerySchema }),
  listUsers
);

router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ body: createUserBodySchema }),
  createUser
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: userIdParamSchema }),
  getUser
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: userIdParamSchema, body: updateUserBodySchema }),
  updateUser
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: userIdParamSchema, body: updateUserStatusBodySchema }),
  updateUserStatus
);

export default router;
