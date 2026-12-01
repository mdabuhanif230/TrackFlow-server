import { z } from 'zod';
import {
  COD_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES_P6,
} from '../models/Payment.model.js';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const paymentIdParamSchema = z.object({
  id: objectIdString,
});

export const refundIdParamSchema = z.object({
  refundId: objectIdString,
});

export const providerParamSchema = z.object({
  provider: z.enum(PAYMENT_PROVIDERS),
});

export const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES_P6).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  codStatus: z.enum(COD_STATUSES).optional(),
  isCod: z.enum(['true', 'false']).optional(),
  customerId: objectIdString.optional(),
  shipmentId: objectIdString.optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  companyId: objectIdString.optional(),
});

export const createPaymentBodySchema = z
  .object({
    shipmentId: objectIdString.nullable().optional(),
    customerId: objectIdString.nullable().optional(),
    branchId: objectIdString.nullable().optional(),
    amount: z.coerce.number().min(0.01, 'Amount must be greater than 0'),
    paymentMethod: z.enum(PAYMENT_METHODS),
    provider: z.enum(PAYMENT_PROVIDERS).default('internal'),
    transactionReference: z.string().trim().max(120).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const updatePaymentStatusBodySchema = z
  .object({
    paymentStatus: z.enum(['Processing', 'Completed', 'Failed', 'Cancelled']),
    transactionReference: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const collectCodBodySchema = z
  .object({
    shipmentId: objectIdString,
    collectionReference: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const submitCodBodySchema = z
  .object({
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const reconcileCodBodySchema = z
  .object({
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const disputeCodBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const createRefundBodySchema = z
  .object({
    amount: z.coerce.number().min(0.01, 'Refund amount must be greater than 0'),
    reason: z.string().trim().min(3).max(300),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const createDisputeBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(300),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const reviewRefundDisputeBodySchema = z
  .object({
    status: z.enum(['Under Review', 'Approved', 'Rejected', 'Resolved']),
    resolutionNotes: z.string().trim().max(500).optional(),
    externalRefundConfirmed: z.boolean().optional(),
  })
  .strict();

export const listRefundsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  recordType: z.enum(['refund', 'dispute']).optional(),
  status: z.enum(['Pending', 'Under Review', 'Approved', 'Rejected', 'Resolved']).optional(),
  companyId: objectIdString.optional(),
});

export const providerWebhookBodySchema = z
  .object({
    paymentReference: z.string().trim().min(4).max(60),
    transactionReference: z.string().trim().min(2).max(120),
    status: z.enum(['Completed', 'Failed']),
    amount: z.coerce.number().min(0),
    raw: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
