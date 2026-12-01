import mongoose from 'mongoose';
import { z } from 'zod';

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

const companySettingsInputSchema = z
  .object({
    allowLiveTrackingMap: z.boolean().optional(),
    defaultBaseFee: z.coerce.number().min(0).max(100000).optional(),
    defaultPerKgFee: z.coerce.number().min(0).max(50000).optional(),
    codFeePercent: z.coerce.number().min(0).max(100).optional(),
  })
  .strict();

const logoSchema = z
  .string()
  .trim()
  .max(500000, 'Logo payload is too large')
  .refine(
    (val) =>
      val === '' ||
      /^https?:\/\/.+/i.test(val) ||
      /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(val),
    { message: 'Logo must be a valid HTTP/HTTPS URL or base64 image data URI' }
  )
  .nullable()
  .optional();

export const companyIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
    message: 'Invalid company ID',
  }),
});

export const listCompaniesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    subscriptionStatus: z.enum(['trial', 'active', 'past_due', 'suspended']).optional(),
    isActive: z.enum(['true', 'false']).optional(),
    sortBy: z.enum(['createdAt', 'name', 'subscriptionStatus']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createCompanyBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/, 'Slug may contain only lowercase letters, numbers, and hyphens')
      .optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(3)
      .max(8)
      .regex(/^[A-Z0-9]+$/, 'Code must be alphanumeric')
      .optional(),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().trim().min(8).max(20),
    logo: logoSchema,
    address: addressInputSchema.optional(),
    country: z.string().trim().min(2).max(80).optional(),
    currency: z.string().trim().length(3).toUpperCase().optional(),
    timezone: z.string().trim().min(2).max(60).optional(),
    settings: companySettingsInputSchema.optional(),
    subscriptionStatus: z.enum(['trial', 'active', 'past_due', 'suspended']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateCurrentCompanyBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(8).max(20).optional(),
    email: z.string().trim().email().toLowerCase().optional(),
    logo: logoSchema,
    address: addressInputSchema.optional(),
    country: z.string().trim().min(2).max(80).optional(),
    currency: z.string().trim().length(3).toUpperCase().optional(),
    timezone: z.string().trim().min(2).max(60).optional(),
    settings: companySettingsInputSchema.optional(),
  })
  .strict();

export const updateCompanyBodySchema = updateCurrentCompanyBodySchema
  .extend({
    subscriptionStatus: z.enum(['trial', 'active', 'past_due', 'suspended']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateCompanyStatusBodySchema = z
  .object({
    subscriptionStatus: z.enum(['trial', 'active', 'past_due', 'suspended']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => data.subscriptionStatus !== undefined || data.isActive !== undefined, {
    message: 'At least one status field (subscriptionStatus or isActive) is required',
  });
