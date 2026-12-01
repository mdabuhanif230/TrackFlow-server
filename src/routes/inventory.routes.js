import { Router } from 'express';
import {
  adjustInventory,
  createInventory,
  getInventory,
  listInventory,
  listInventoryTransactions,
  transferInventory,
  updateInventory,
} from '../controllers/inventory.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  adjustStockBodySchema,
  createInventoryBodySchema,
  inventoryIdParamSchema,
  listInventoryQuerySchema,
  listInventoryTransactionsQuerySchema,
  transferStockBodySchema,
  updateInventoryBodySchema,
} from '../validators/inventory.validator.js';

const router = Router();

const INVENTORY_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.WAREHOUSE_MANAGER,
];

router.use(authenticate, enforceTenantScope, authorizeRoles(...INVENTORY_ROLES));

router.get('/', validate({ query: listInventoryQuerySchema }), listInventory);
router.post('/', validate({ body: createInventoryBodySchema }), createInventory);

router.get(
  '/transactions',
  validate({ query: listInventoryTransactionsQuerySchema }),
  listInventoryTransactions
);

router.post('/transfer', validate({ body: transferStockBodySchema }), transferInventory);

router.get('/:id', validate({ params: inventoryIdParamSchema }), getInventory);
router.patch(
  '/:id',
  validate({ params: inventoryIdParamSchema, body: updateInventoryBodySchema }),
  updateInventory
);
router.post(
  '/:id/adjust',
  validate({ params: inventoryIdParamSchema, body: adjustStockBodySchema }),
  adjustInventory
);

export default router;
