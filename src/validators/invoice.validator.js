import { z } from 'zod';
import { INVOICE_STATUSES } from '../models/Invoice.model.js';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const invoiceIdParamSchema = z.object({
  id: objectIdString,
});

export const listInvoicesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  customerId: objectIdString.optional(),
  companyId: objectIdString.optional(),
});

export const createInvoiceBodySchema = z
  .object({
    customerId: objectIdString,
    shipmentIds: z.array(objectIdString).max(100).optional(),
    lineItems: z
      .array(
        z
          .object({
            description: z.string().trim().min(2).max(200),
            quantity: z.coerce.number().int().min(1),
            unitPrice: z.coerce.number().min(0),
          })
          .strict()
      )
      .min(1, 'At least one line item is required'),
    discount: z.coerce.number().min(0).default(0),
    taxRatePercent: z.coerce.number().min(0).max(100).default(0),
    dueDate: z.string().datetime(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const recordInvoicePaymentBodySchema = z
  .object({
    amount: z.coerce.number().min(0.01, 'Payment amount must be greater than 0'),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
