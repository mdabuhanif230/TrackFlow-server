import { z } from 'zod';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const DELIVERY_FAILURE_REASONS = [
  'Customer unavailable',
  'Incorrect address',
  'Customer refused delivery',
  'Delivery location inaccessible',
  'Other',
];

export const shipmentIdDeliveryParamSchema = z.object({
  shipmentId: objectIdString,
});

export const listDeliveriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.string().trim().max(40).optional(),
  branchId: objectIdString.optional(),
  companyId: objectIdString.optional(),
});

export const startDeliveryBodySchema = z
  .object({
    locationLabel: z.string().trim().max(150).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const completeDeliveryBodySchema = z
  .object({
    recipientName: z.string().trim().min(2, 'Recipient name is required').max(120),
    notes: z.string().trim().max(500).optional(),
    signatureDataUrl: z.string().max(500000).optional(),
    photoDataUrl: z.string().max(3000000).optional(),
    locationLabel: z.string().trim().max(150).optional(),
  })
  .strict();

export const failDeliveryBodySchema = z
  .object({
    reason: z.enum(DELIVERY_FAILURE_REASONS),
    notes: z.string().trim().max(500).optional(),
    locationLabel: z.string().trim().max(150).optional(),
  })
  .strict();

export const rescheduleDeliveryBodySchema = z
  .object({
    notes: z.string().trim().max(500).optional(),
    locationLabel: z.string().trim().max(150).optional(),
  })
  .strict();

export const returnDeliveryBodySchema = z
  .object({
    reason: z.string().trim().min(2).max(300).optional(),
    notes: z.string().trim().max(500).optional(),
    locationLabel: z.string().trim().max(150).optional(),
  })
  .strict();
