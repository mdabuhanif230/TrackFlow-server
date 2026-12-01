import { z } from 'zod';
import { BILLING_CYCLES, SUBSCRIPTION_STATUSES } from '../models/Subscription.model.js';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const planIdParamSchema = z.object({
  id: objectIdString,
});

export const companyIdParamSchema = z.object({
  companyId: objectIdString,
});

const limitsSchema = z
  .object({
    maxUsers: z.coerce.number().int().min(-1).optional(),
    maxBranches: z.coerce.number().int().min(-1).optional(),
    maxWarehouses: z.coerce.number().int().min(-1).optional(),
    maxMonthlyShipments: z.coerce.number().int().min(-1).optional(),
    maxDeliveryAgents: z.coerce.number().int().min(-1).optional(),
    maxVehicles: z.coerce.number().int().min(-1).optional(),
  })
  .strict();

const featuresSchema = z
  .object({
    inventoryManagement: z.boolean().optional(),
    fleetManagement: z.boolean().optional(),
    financialReports: z.boolean().optional(),
    advancedAnalytics: z.boolean().optional(),
    customConfig: z.boolean().optional(),
    prioritySupport: z.boolean().optional(),
  })
  .strict();

export const createPlanBodySchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(30),
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).optional(),
    currency: z.string().trim().toUpperCase().min(3).max(5).default('BDT'),
    monthlyPrice: z.coerce.number().min(0).default(0),
    yearlyPrice: z.coerce.number().min(0).default(0),
    trialDays: z.coerce.number().int().min(0).default(14),
    gracePeriodDays: z.coerce.number().int().min(0).default(7),
    limits: limitsSchema.optional(),
    features: featuresSchema.optional(),
    isActive: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    sortOrder: z.coerce.number().int().optional(),
  })
  .strict();

export const updatePlanBodySchema = createPlanBodySchema.partial().strict();

export const assignSubscriptionBodySchema = z
  .object({
    planCode: z.string().trim().toUpperCase().min(2).max(30),
    billingCycle: z.enum(BILLING_CYCLES).default('monthly'),
    status: z.enum(SUBSCRIPTION_STATUSES).optional(),
    customLimitOverrides: limitsSchema.optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const changeSubscriptionBodySchema = z
  .object({
    planCode: z.string().trim().toUpperCase().min(2).max(30),
    billingCycle: z.enum(BILLING_CYCLES).default('monthly'),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const cancelSubscriptionBodySchema = z
  .object({
    reason: z.string().trim().min(2).max(300).optional(),
  })
  .strict();
