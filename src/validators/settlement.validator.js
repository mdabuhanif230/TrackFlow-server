import { z } from 'zod';
import { SETTLEMENT_STATUSES } from '../models/Settlement.model.js';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const settlementIdParamSchema = z.object({
  id: objectIdString,
});

export const merchantCustomerParamSchema = z.object({
  customerId: objectIdString,
});

export const listSettlementsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.enum(SETTLEMENT_STATUSES).optional(),
  customerId: objectIdString.optional(),
  companyId: objectIdString.optional(),
});

export const createSettlementBodySchema = z
  .object({
    customerId: objectIdString,
    paymentIds: z.array(objectIdString).min(1, 'At least one reconciled COD payment is required'),
    otherFees: z.coerce.number().min(0).default(0),
    previousAdjustments: z.coerce.number().default(0),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const addSettlementAdjustmentBodySchema = z
  .object({
    description: z.string().trim().min(2).max(200),
    amount: z.coerce.number(),
  })
  .strict();

export const paySettlementBodySchema = z
  .object({
    payoutReference: z.string().trim().min(2).max(120).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();
