import { z } from 'zod';
import { ROUTE_STOP_STATUSES } from '../models/DeliveryRoute.model.js';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const routeIdParamSchema = z.object({
  id: objectIdString,
});

export const routeStopParamSchema = z.object({
  id: objectIdString,
  stopId: objectIdString,
});

export const listRoutesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  branchId: objectIdString.optional(),
  tripId: objectIdString.optional(),
  companyId: objectIdString.optional(),
});

const stopInputSchema = z
  .object({
    shipmentId: objectIdString.nullable().optional(),
    trackingNumber: z.string().trim().max(32).optional(),
    recipientName: z.string().trim().max(120).optional(),
    addressLabel: z.string().trim().min(2).max(250),
    coordinates: z.array(z.coerce.number()).length(2).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const createRouteBodySchema = z
  .object({
    branchId: objectIdString,
    tripId: objectIdString.nullable().optional(),
    name: z.string().trim().min(2).max(120),
    stops: z.array(stopInputSchema).max(100).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const addRouteStopBodySchema = stopInputSchema;

export const reorderRouteStopsBodySchema = z
  .object({
    stopIds: z.array(objectIdString).min(1).max(100),
  })
  .strict();

export const updateRouteStopStatusBodySchema = z
  .object({
    status: z.enum(ROUTE_STOP_STATUSES),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
