import { Router } from 'express';
import { z } from 'zod';
import { getFinancialDashboard, getFinancialReport } from '../controllers/finance.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { enforceTenantScope } from '../middleware/tenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';

const router = Router();

const reportQuerySchema = z.object({
  reportType: z
    .enum(['payments', 'cod', 'settlements', 'invoices', 'refunds', 'outstanding'])
    .default('payments'),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  paymentMethod: z.string().trim().max(60).optional(),
  status: z.string().trim().max(40).optional(),
  customerId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  format: z.enum(['json', 'csv']).default('json'),
  companyId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
});

const FINANCE_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.COMPANY_ADMIN,
  ROLES.BRANCH_MANAGER,
  ROLES.BUSINESS_CUSTOMER,
];

router.use(authenticate, enforceTenantScope, authorizeRoles(...FINANCE_ROLES));

router.get('/dashboard', getFinancialDashboard);
router.get('/reports', validate({ query: reportQuerySchema }), getFinancialReport);

export default router;
