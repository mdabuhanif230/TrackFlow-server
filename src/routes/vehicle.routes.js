import { Router } from 'express';
import {
  addMaintenanceRecord,
  createVehicle,
  getVehicle,
  listVehicles,
  updateVehicle,
  updateVehicleStatus,
} from '../controllers/vehicle.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES, TENANT_STAFF_ROLES } from '../constants/roles.js';
import {
  addMaintenanceRecordBodySchema,
  createVehicleBodySchema,
  listVehiclesQuerySchema,
  updateVehicleBodySchema,
  updateVehicleStatusBodySchema,
  vehicleIdParamSchema,
} from '../validators/vehicle.validator.js';

const router = Router();

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES),
  validate({ query: listVehiclesQuerySchema }),
  listVehicles
);

router.post(
  '/',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ body: createVehicleBodySchema }),
  createVehicle
);

router.get(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ...TENANT_STAFF_ROLES),
  validate({ params: vehicleIdParamSchema }),
  getVehicle
);

router.patch(
  '/:id',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: vehicleIdParamSchema, body: updateVehicleBodySchema }),
  updateVehicle
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: vehicleIdParamSchema, body: updateVehicleStatusBodySchema }),
  updateVehicleStatus
);

router.post(
  '/:id/maintenance',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER),
  validate({ params: vehicleIdParamSchema, body: addMaintenanceRecordBodySchema }),
  addMaintenanceRecord
);

export default router;
