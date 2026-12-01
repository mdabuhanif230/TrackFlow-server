import mongoose from 'mongoose';
import { z } from 'zod';
import { BRANCH_TYPES } from '../models/Branch.model.js';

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

const locationInputSchema = z
  .object({
    type: z.literal('Point').default('Point'),
    coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  })
  .strict();

export const branchIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listBranchesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    type: z.enum(BRANCH_TYPES).optional(),
    isActive: z.enum(['true', 'false']).optional(),
    sortBy: z.enum(['createdAt', 'name', 'code', 'type']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createBranchBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(20)
      .regex(/^[A-Z0-9-]+$/, 'Branch code must be alphanumeric or hyphens'),
    type: z.enum(BRANCH_TYPES).optional(),
    phone: z.string().trim().min(7).max(20),
    email: z.union([z.string().trim().email().toLowerCase(), z.literal('')]).optional(),
    managerId: objectIdSchema.nullable().optional(),
    assignedUserIds: z.array(objectIdSchema).max(100).optional(),
    address: addressInputSchema.optional(),
    location: locationInputSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateBranchBodySchema = createBranchBodySchema.partial().strict();

export const updateBranchStatusBodySchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const assignBranchUsersBodySchema = z
  .object({
    managerId: objectIdSchema.nullable().optional(),
    assignedUserIds: z.array(objectIdSchema).max(100).optional(),
  })
  .strict();
