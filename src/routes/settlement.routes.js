import { Router } from 'express';
import {
  addSettlementAdjustment,
  approveSettlement,
  createSettlement,
  getMerchantBalance,
  getSettlement,
  listSettlements,
  markSettlementPaid,
} from '../controllers/settlement.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  addSettlementAdjustmentBodySchema,
  createSettlementBodySchema,
  listSettlementsQuerySchema,
  merchantCustomerParamSchema,
  paySettlementBodySchema,
  settlementIdParamSchema,
} from '../validators/settlement.validator.js';

const router = Router();

const SETTLEMENT_VIEW_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.BUSINESS_CUSTOMER,
];

const SETTLEMENT_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN];

router.use(authenticate, enforceTenantScope);

router.get(
  '/merchant-balance/:customerId',
  authorizeRoles(...SETTLEMENT_VIEW_ROLES),
  validate({ params: merchantCustomerParamSchema }),
  getMerchantBalance
);

router.get(
  '/',
  authorizeRoles(...SETTLEMENT_VIEW_ROLES),
  validate({ query: listSettlementsQuerySchema }),
  listSettlements
);

router.post(
  '/',
  authorizeRoles(...SETTLEMENT_MANAGE_ROLES, ROLES.BRANCH_MANAGER),
  validate({ body: createSettlementBodySchema }),
  createSettlement
);

router.get(
  '/:id',
  authorizeRoles(...SETTLEMENT_VIEW_ROLES),
  validate({ params: settlementIdParamSchema }),
  getSettlement
);

router.post(
  '/:id/adjustments',
  authorizeRoles(...SETTLEMENT_MANAGE_ROLES),
  validate({ params: settlementIdParamSchema, body: addSettlementAdjustmentBodySchema }),
  addSettlementAdjustment
);

router.patch(
  '/:id/approve',
  authorizeRoles(...SETTLEMENT_MANAGE_ROLES),
  validate({ params: settlementIdParamSchema }),
  approveSettlement
);

router.patch(
  '/:id/pay',
  authorizeRoles(...SETTLEMENT_MANAGE_ROLES),
  validate({ params: settlementIdParamSchema, body: paySettlementBodySchema }),
  markSettlementPaid
);

export default router;
