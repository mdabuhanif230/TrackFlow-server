import mongoose from 'mongoose';
import { z } from 'zod';
import { ALL_ROLES, ROLES } from '../constants/roles.js';

const objectIdSchema = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), { message: 'Invalid ID format' });

export const userIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listUsersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    role: z.enum(ALL_ROLES).optional(),
    isActive: z.enum(['true', 'false']).optional(),
    sortBy: z.enum(['createdAt', 'name', 'role']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createUserBodySchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().toLowerCase(),
    password: z
      .string()
      .min(8)
      .max(100)
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
      .regex(/[0-9]/, 'Password must contain at least one number'),
    phone: z.string().trim().max(20).optional(),
    role: z.enum(ALL_ROLES).default(ROLES.DELIVERY_AGENT),
    companyId: objectIdSchema.optional(),
    assignedBranchIds: z.array(objectIdSchema).max(50).optional(),
    assignedWarehouseIds: z.array(objectIdSchema).max(50).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateUserBodySchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(20).optional(),
    role: z.enum(ALL_ROLES).optional(),
    assignedBranchIds: z.array(objectIdSchema).max(50).optional(),
    assignedWarehouseIds: z.array(objectIdSchema).max(50).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateUserStatusBodySchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();
