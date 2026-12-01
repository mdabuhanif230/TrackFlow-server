import { z } from 'zod';
import { TRIP_STATUSES } from '../models/DeliveryTrip.model.js';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const tripIdParamSchema = z.object({
  id: objectIdString,
});

export const listTripsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.enum(TRIP_STATUSES).optional(),
  branchId: objectIdString.optional(),
  deliveryAgentId: objectIdString.optional(),
  vehicleId: objectIdString.optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  companyId: objectIdString.optional(),
});

export const createTripBodySchema = z
  .object({
    branchId: objectIdString,
    deliveryAgentId: objectIdString.nullable().optional(),
    vehicleId: objectIdString.nullable().optional(),
    shipmentIds: z.array(objectIdString).max(100).optional(),
    plannedStartAt: z.string().datetime().nullable().optional(),
    routeName: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const assignTripBodySchema = z
  .object({
    deliveryAgentId: objectIdString.nullable().optional(),
    vehicleId: objectIdString.nullable().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict()
  .refine((d) => d.deliveryAgentId !== undefined || d.vehicleId !== undefined, {
    message: 'At least one of deliveryAgentId or vehicleId is required',
  });

export const tripShipmentsBodySchema = z
  .object({
    shipmentIds: z.array(objectIdString).min(1).max(100),
  })
  .strict();

export const updateTripStatusBodySchema = z
  .object({
    status: z.enum(['Planned', 'Assigned', 'Started', 'In Progress', 'Completed', 'Cancelled']),
    notes: z.string().trim().max(500).optional(),
    cancellationReason: z.string().trim().max(300).optional(),
  })
  .strict();
