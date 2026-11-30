import mongoose from 'mongoose';
import { z } from 'zod';

export const companyIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
    message: 'Invalid company ID',
  }),
});

export const updateCurrentCompanyBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(8).max(20).optional(),
    email: z.string().trim().email().toLowerCase().optional(),
    country: z.string().trim().min(2).max(80).optional(),
    currency: z.string().trim().length(3).toUpperCase().optional(),
    timezone: z.string().trim().min(2).max(60).optional(),
  })
  .strict();
