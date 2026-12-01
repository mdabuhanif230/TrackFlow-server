import { Router } from 'express';
import {
  createWarehouse,
  getWarehouse,
  listWarehouses,
  updateWarehouse,
  updateWarehouseStatus,
} from '../controllers/warehouse.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import {
  createWarehouseBodySchema,
  listWarehousesQuerySchema,
  updateWarehouseBodySchema,
  updateWarehouseStatusBodySchema,
  warehouseIdParamSchema,
} from '../validators/warehouse.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES),
  validate({ query: listWarehousesQuerySchema }),
  listWarehouses
);

router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ body: createWarehouseBodySchema }),
  createWarehouse
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES),
  validate({ params: warehouseIdParamSchema }),
  getWarehouse
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.WAREHOUSE_MANAGER),
  validate({ params: warehouseIdParamSchema, body: updateWarehouseBodySchema }),
  updateWarehouse
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: warehouseIdParamSchema, body: updateWarehouseStatusBodySchema }),
  updateWarehouseStatus
);

export default router;
