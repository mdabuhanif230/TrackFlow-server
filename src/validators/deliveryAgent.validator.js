import mongoose from 'mongoose';
import { z } from 'zod';
import { AGENT_AVAILABILITY_STATUSES } from '../models/DeliveryAgent.model.js';

const objectIdSchema = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), { message: 'Invalid ID format' });

export const deliveryAgentIdParamSchema = z.object({
  id: objectIdSchema,
});

export const listDeliveryAgentsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    availabilityStatus: z.enum(AGENT_AVAILABILITY_STATUSES).optional(),
    branchId: objectIdSchema.optional(),
    isActive: z.enum(['true', 'false']).optional(),
    sortBy: z.enum(['createdAt', 'employeeCode', 'availabilityStatus']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createDeliveryAgentBodySchema = z
  .object({
    userId: objectIdSchema,
    branchId: objectIdSchema,
    vehicleId: objectIdSchema.nullable().optional(),
    employeeCode: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(24)
      .regex(/^[A-Z0-9-]+$/, 'Employee code must be alphanumeric or hyphens')
      .optional(),
    phone: z.string().trim().max(20).optional(),
    licenseNumber: z.string().trim().max(50).optional(),
    availabilityStatus: z.enum(AGENT_AVAILABILITY_STATUSES).optional(),
    isActive: z.boolean().optional(),
    locationSharingEnabled: z.boolean().optional(),
  })
  .strict();

export const updateDeliveryAgentBodySchema = z
  .object({
    branchId: objectIdSchema.optional(),
    vehicleId: objectIdSchema.nullable().optional(),
    phone: z.string().trim().max(20).optional(),
    licenseNumber: z.string().trim().max(50).optional(),
    availabilityStatus: z.enum(AGENT_AVAILABILITY_STATUSES).optional(),
    isActive: z.boolean().optional(),
    locationSharingEnabled: z.boolean().optional(),
  })
  .strict();

export const updateDeliveryAgentStatusBodySchema = z
  .object({
    isActive: z.boolean().optional(),
    availabilityStatus: z.enum(AGENT_AVAILABILITY_STATUSES).optional(),
  })
  .strict()
  .refine((data) => data.isActive !== undefined || data.availabilityStatus !== undefined, {
    message: 'At least one of isActive or availabilityStatus is required',
  });
