import mongoose from 'mongoose';
import { z } from 'zod';
import { CUSTOMER_STATUSES, CUSTOMER_TYPES } from '../models/Customer.model.js';

const objectIdSchema = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), { message: 'Invalid ID format' });

const addressInputSchema = z
  .object({
    label: z.string().trim().max(80).optional(),
    street: z.string().trim().max(200).optional(),
    area: z.string().trim().max(120).optional(),
    city: z.string().trim().max(100).optional(),
    district: z.string().trim().max(100).optional(),
    division: z.string().trim().max(100).optional(),
    postalCode: z.string().trim().max(30).optional(),
    country: z.string().trim().max(80).optional(),
  })
  .strict();

export const customerIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listCustomersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    customerType: z.enum(CUSTOMER_TYPES).optional(),
    status: z.enum(CUSTOMER_STATUSES).optional(),
    sortBy: z.enum(['createdAt', 'name', 'customerCode']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createCustomerBodySchema = z
  .object({
    customerCode: z
      .string()
      .trim()
      .toUpperCase()
      .min(3)
      .max(24)
      .regex(/^[A-Z0-9-]+$/, 'Customer code must be alphanumeric or hyphens')
      .optional(),
    customerType: z.enum(CUSTOMER_TYPES).default('individual'),
    name: z.string().trim().min(2).max(120),
    businessName: z.string().trim().max(150).optional(),
    email: z.union([z.string().trim().email().toLowerCase(), z.literal('')]).optional(),
    phone: z.string().trim().min(7).max(20),
    alternativePhone: z.string().trim().max(20).optional(),
    defaultAddress: addressInputSchema.optional(),
    savedAddresses: z.array(addressInputSchema).max(20).optional(),
    notes: z.string().trim().max(1000).optional(),
    status: z.enum(CUSTOMER_STATUSES).optional(),
    userId: objectIdSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (data) => data.customerType !== 'business' || (data.businessName && data.businessName.length >= 2),
    {
      message: 'Business name is required for business customers',
      path: ['businessName'],
    }
  );

export const updateCustomerBodySchema = z
  .object({
    customerCode: z
      .string()
      .trim()
      .toUpperCase()
      .min(3)
      .max(24)
      .regex(/^[A-Z0-9-]+$/, 'Customer code must be alphanumeric or hyphens')
      .optional(),
    customerType: z.enum(CUSTOMER_TYPES).optional(),
    name: z.string().trim().min(2).max(120).optional(),
    businessName: z.string().trim().max(150).optional(),
    email: z.union([z.string().trim().email().toLowerCase(), z.literal('')]).optional(),
    phone: z.string().trim().min(7).max(20).optional(),
    alternativePhone: z.string().trim().max(20).optional(),
    defaultAddress: addressInputSchema.optional(),
    savedAddresses: z.array(addressInputSchema).max(20).optional(),
    notes: z.string().trim().max(1000).optional(),
    status: z.enum(CUSTOMER_STATUSES).optional(),
  })
  .strict();

export const updateCustomerStatusBodySchema = z
  .object({
    status: z.enum(CUSTOMER_STATUSES),
  })
  .strict();
