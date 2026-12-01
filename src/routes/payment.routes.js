import { Router } from 'express';
import {
  collectCod,
  createDispute,
  createPayment,
  disputeCod,
  getCodOverview,
  getPayment,
  getPaymentProviders,
  listPayments,
  listRefundsDisputes,
  processProviderWebhook,
  reconcileCod,
  requestRefund,
  reviewRefundDispute,
  submitCod,
  updatePaymentStatus,
} from '../controllers/payment.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  collectCodBodySchema,
  createDisputeBodySchema,
  createPaymentBodySchema,
  createRefundBodySchema,
  disputeCodBodySchema,
  listPaymentsQuerySchema,
  listRefundsQuerySchema,
  paymentIdParamSchema,
  providerParamSchema,
  providerWebhookBodySchema,
  reconcileCodBodySchema,
  refundIdParamSchema,
  reviewRefundDisputeBodySchema,
  submitCodBodySchema,
  updatePaymentStatusBodySchema,
} from '../validators/payment.validator.js';

const router = Router();

const FINANCE_VIEW_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.DELIVERY_AGENT,
  ROLES.BUSINESS_CUSTOMER,
];

const FINANCE_MANAGE_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
];

// Provider callback endpoint (verified via HMAC / sandbox signature)
router.post(
  '/webhook/:provider',
  validate({ params: providerParamSchema, body: providerWebhookBodySchema }),
  processProviderWebhook
);

router.use(authenticate, enforceTenantScope);

router.get('/providers', authorizeRoles(...FINANCE_VIEW_ROLES), getPaymentProviders);

router.get(
  '/cod/overview',
  authorizeRoles(...FINANCE_VIEW_ROLES),
  validate({ query: listPaymentsQuerySchema }),
  getCodOverview
);

router.post(
  '/cod/collect',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.DELIVERY_AGENT
  ),
  validate({ body: collectCodBodySchema }),
  collectCod
);

router.get(
  '/refunds',
  authorizeRoles(...FINANCE_MANAGE_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ query: listRefundsQuerySchema }),
  listRefundsDisputes
);

router.patch(
  '/refunds/:refundId/review',
  authorizeRoles(ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN),
  validate({ params: refundIdParamSchema, body: reviewRefundDisputeBodySchema }),
  reviewRefundDispute
);

router.get(
  '/',
  authorizeRoles(...FINANCE_VIEW_ROLES),
  validate({ query: listPaymentsQuerySchema }),
  listPayments
);

router.post(
  '/',
  authorizeRoles(...FINANCE_MANAGE_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ body: createPaymentBodySchema }),
  createPayment
);

router.get(
  '/:id',
  authorizeRoles(...FINANCE_VIEW_ROLES),
  validate({ params: paymentIdParamSchema }),
  getPayment
);

router.patch(
  '/:id/status',
  authorizeRoles(...FINANCE_MANAGE_ROLES),
  validate({ params: paymentIdParamSchema, body: updatePaymentStatusBodySchema }),
  updatePaymentStatus
);

router.post(
  '/:id/cod/submit',
  authorizeRoles(
    ROLES.SUPER_ADMIN,
    ROLES.COMPANY_ADMIN,
    ROLES.BRANCH_MANAGER,
    ROLES.DELIVERY_AGENT
  ),
  validate({ params: paymentIdParamSchema, body: submitCodBodySchema }),
  submitCod
);

router.post(
  '/:id/cod/reconcile',
  authorizeRoles(...FINANCE_MANAGE_ROLES),
  validate({ params: paymentIdParamSchema, body: reconcileCodBodySchema }),
  reconcileCod
);

router.post(
  '/:id/cod/dispute',
  authorizeRoles(...FINANCE_MANAGE_ROLES),
  validate({ params: paymentIdParamSchema, body: disputeCodBodySchema }),
  disputeCod
);

router.post(
  '/:id/refunds',
  authorizeRoles(...FINANCE_MANAGE_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ params: paymentIdParamSchema, body: createRefundBodySchema }),
  requestRefund
);

router.post(
  '/:id/disputes',
  authorizeRoles(...FINANCE_MANAGE_ROLES, ROLES.BUSINESS_CUSTOMER),
  validate({ params: paymentIdParamSchema, body: createDisputeBodySchema }),
  createDispute
);

export default router;
