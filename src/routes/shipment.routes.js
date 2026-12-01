import { Router } from 'express';
import {
  assignShipment,
  createShipment,
  getShipment,
  listShipments,
  reserveShipmentInventory,
  updateShipment,
  updateShipmentStatus,
} from '../controllers/shipment.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import {
  assignShipmentBodySchema,
  createShipmentBodySchema,
  listShipmentsQuerySchema,
  reserveShipmentInventoryBodySchema,
  shipmentIdParamSchema,
  updateShipmentBodySchema,
  updateShipmentStatusBodySchema,
} from '../validators/shipment.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ query: listShipmentsQuerySchema }),
  listShipments
);

router.post(
  '/',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.BUSINESS_CUSTOMER
  ),
  validate({ body: createShipmentBodySchema }),
  createShipment
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ params: shipmentIdParamSchema }),
  getShipment
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: shipmentIdParamSchema, body: updateShipmentBodySchema }),
  updateShipment
);

router.patch(
  '/:id/assign',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.WAREHOUSE_MANAGER
  ),
  validate({ params: shipmentIdParamSchema, body: assignShipmentBodySchema }),
  assignShipment
);

router.patch(
  '/:id/status',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ...TENANT_STAFF_ROLES,
    ROLES.BUSINESS_CUSTOMER
  ),
  validate({ params: shipmentIdParamSchema, body: updateShipmentStatusBodySchema }),
  updateShipmentStatus
);

router.post(
  '/:id/reserve-inventory',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.WAREHOUSE_MANAGER
  ),
  validate({ params: shipmentIdParamSchema, body: reserveShipmentInventoryBodySchema }),
  reserveShipmentInventory
);

export default router;
