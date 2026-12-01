import { Router } from 'express';
import {
  cancelInvoice,
  createInvoice,
  getInvoice,
  listInvoices,
  recordInvoicePayment,
} from '../controllers/invoice.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  createInvoiceBodySchema,
  invoiceIdParamSchema,
  listInvoicesQuerySchema,
  recordInvoicePaymentBodySchema,
} from '../validators/invoice.validator.js';

const router = Router();

const INVOICE_VIEW_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.BUSINESS_CUSTOMER,
];

const INVOICE_MANAGE_ROLES = [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN];

router.use(authenticate, enforceTenantScope);

router.get(
  '/',
  authorizeRoles(...INVOICE_VIEW_ROLES),
  validate({ query: listInvoicesQuerySchema }),
  listInvoices
);

router.post(
  '/',
  authorizeRoles(...INVOICE_MANAGE_ROLES, ROLES.BRANCH_MANAGER),
  validate({ body: createInvoiceBodySchema }),
  createInvoice
);

router.get(
  '/:id',
  authorizeRoles(...INVOICE_VIEW_ROLES),
  validate({ params: invoiceIdParamSchema }),
  getInvoice
);

router.patch(
  '/:id/payment',
  authorizeRoles(...INVOICE_MANAGE_ROLES, ROLES.BRANCH_MANAGER),
  validate({ params: invoiceIdParamSchema, body: recordInvoicePaymentBodySchema }),
  recordInvoicePayment
);

router.patch(
  '/:id/cancel',
  authorizeRoles(...INVOICE_MANAGE_ROLES),
  validate({ params: invoiceIdParamSchema }),
  cancelInvoice
);

export default router;
