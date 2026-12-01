import mongoose from 'mongoose';
import { z } from 'zod';
import { WAREHOUSE_STATUSES } from '../models/Warehouse.model.js';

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

export const warehouseIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listWarehousesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    status: z.enum(WAREHOUSE_STATUSES).optional(),
    branchId: objectIdSchema.optional(),
    sortBy: z.enum(['createdAt', 'name', 'code', 'totalCapacityUnits']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createWarehouseBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(20)
      .regex(/^[A-Z0-9-]+$/, 'Warehouse code must be alphanumeric or hyphens'),
    branchId: objectIdSchema.nullable().optional(),
    managerId: objectIdSchema.nullable().optional(),
    phone: z.string().trim().max(20).optional(),
    email: z.union([z.string().trim().email().toLowerCase(), z.literal('')]).optional(),
    address: addressInputSchema.optional(),
    totalCapacityUnits: z.coerce.number().int().min(1),
    usedCapacityUnits: z.coerce.number().int().min(0).optional(),
    status: z.enum(WAREHOUSE_STATUSES).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.usedCapacityUnits === undefined || data.usedCapacityUnits <= data.totalCapacityUnits,
    { message: 'Used capacity cannot exceed total capacity', path: ['usedCapacityUnits'] }
  );

export const updateWarehouseBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(20)
      .regex(/^[A-Z0-9-]+$/, 'Warehouse code must be alphanumeric or hyphens')
      .optional(),
    branchId: objectIdSchema.nullable().optional(),
    managerId: objectIdSchema.nullable().optional(),
    phone: z.string().trim().max(20).optional(),
    email: z.union([z.string().trim().email().toLowerCase(), z.literal('')]).optional(),
    address: addressInputSchema.optional(),
    totalCapacityUnits: z.coerce.number().int().min(1).optional(),
    usedCapacityUnits: z.coerce.number().int().min(0).optional(),
    status: z.enum(WAREHOUSE_STATUSES).optional(),
  })
  .strict();

export const updateWarehouseStatusBodySchema = z
  .object({
    status: z.enum(WAREHOUSE_STATUSES),
  })
  .strict();
