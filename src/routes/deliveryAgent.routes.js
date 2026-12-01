import { Router } from 'express';
import {
  createDeliveryAgent,
  getDeliveryAgent,
  listDeliveryAgents,
  updateDeliveryAgent,
  updateDeliveryAgentStatus,
} from '../controllers/deliveryAgent.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import {
  createDeliveryAgentBodySchema,
  deliveryAgentIdParamSchema,
  listDeliveryAgentsQuerySchema,
  updateDeliveryAgentBodySchema,
  updateDeliveryAgentStatusBodySchema,
} from '../validators/deliveryAgent.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES),
  validate({ query: listDeliveryAgentsQuerySchema }),
  listDeliveryAgents
);

router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ body: createDeliveryAgentBodySchema }),
  createDeliveryAgent
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES),
  validate({ params: deliveryAgentIdParamSchema }),
  getDeliveryAgent
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.DELIVERY_AGENT),
  validate({ params: deliveryAgentIdParamSchema, body: updateDeliveryAgentBodySchema }),
  updateDeliveryAgent
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: deliveryAgentIdParamSchema, body: updateDeliveryAgentStatusBodySchema }),
  updateDeliveryAgentStatus
);

export default router;
