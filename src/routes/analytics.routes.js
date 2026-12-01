import { Router } from 'express';
import { getOverview, getPlatformStats } from '../controllers/analytics.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { ROLES, ALL_ROLES } from '../constants/roles.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get('/overview', authorizeRoles(...ALL_ROLES), getOverview);
router.get('/platform', authorizeRoles(ROLES.SUPER_ADMIN), getPlatformStats);

export default router;
