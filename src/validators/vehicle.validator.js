import mongoose from 'mongoose';
import { z } from 'zod';
import { VEHICLE_STATUSES, VEHICLE_TYPES } from '../models/Vehicle.model.js';

const objectIdSchema = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), { message: 'Invalid ID format' });

export const vehicleIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listVehiclesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    type: z.enum(VEHICLE_TYPES).optional(),
    status: z.enum(VEHICLE_STATUSES).optional(),
    branchId: objectIdSchema.optional(),
    isActive: z.enum(['true', 'false']).optional(),
    sortBy: z.enum(['createdAt', 'registrationNumber', 'capacityKg', 'status']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createVehicleBodySchema = z
  .object({
    branchId: objectIdSchema.nullable().optional(),
    registrationNumber: z.string().trim().toUpperCase().min(3).max(30),
    type: z.enum(VEHICLE_TYPES),
    makeModel: z.string().trim().max(120).optional(),
    capacityKg: z.coerce.number().min(1).max(100000),
    assignedDriverId: objectIdSchema.nullable().optional(),
    status: z.enum(VEHICLE_STATUSES).optional(),
    isActive: z.boolean().optional(),
    insuranceExpiry: z.string().datetime().nullable().optional(),
  })
  .strict();

export const updateVehicleBodySchema = createVehicleBodySchema.partial().strict();

export const updateVehicleStatusBodySchema = z
  .object({
    status: z.enum(VEHICLE_STATUSES).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => data.status !== undefined || data.isActive !== undefined, {
    message: 'At least one of status or isActive is required',
  });

export const addMaintenanceRecordBodySchema = z
  .object({
    date: z.string().datetime().optional(),
    description: z.string().trim().min(3).max(300),
    cost: z.coerce.number().min(0).optional(),
    performedBy: z.string().trim().max(120).optional(),
    nextDueDate: z.string().datetime().nullable().optional(),
  })
  .strict();
