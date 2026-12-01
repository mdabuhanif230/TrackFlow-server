import mongoose from 'mongoose';
import { z } from 'zod';
import { SHIPMENT_STATUSES } from '../constants/shipmentStatuses.js';
import { FULFILLMENT_TYPES, PAYMENT_MODES, SERVICE_TYPES } from '../models/Shipment.model.js';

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

const partyInputSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(7).max(20),
    email: z.union([z.string().trim().email().toLowerCase(), z.literal('')]).optional(),
    address: addressInputSchema,
  })
  .strict();

export const shipmentIdParamSchema = z.object({
  id: objectIdSchema,
});

export const trackingNumberParamSchema = z.object({
  trackingNumber: z
    .string()
    .trim()
    .min(6)
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/, 'Invalid tracking number format'),
});

export const listShipmentsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    status: z.enum(SHIPMENT_STATUSES).optional(),
    serviceType: z.enum(SERVICE_TYPES).optional(),
    paymentMode: z.enum(PAYMENT_MODES).optional(),
    branchId: objectIdSchema.optional(),
    warehouseId: objectIdSchema.optional(),
    assignedAgentId: objectIdSchema.optional(),
    customerId: objectIdSchema.optional(),
    dateFrom: z.string().optional(),
    dateTo: z.string().optional(),
    sortBy: z.enum(['createdAt', 'status', 'trackingNumber']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const createShipmentBodySchema = z
  .object({
    customerId: objectIdSchema,
    originBranchId: objectIdSchema.nullable().optional(),
    destinationBranchId: objectIdSchema.nullable().optional(),
    currentWarehouseId: objectIdSchema.nullable().optional(),
    assignedAgentId: objectIdSchema.nullable().optional(),
    assignedVehicleId: objectIdSchema.nullable().optional(),
    sender: partyInputSchema,
    recipient: partyInputSchema,
    parcel: z
      .object({
        description: z.string().trim().min(2).max(300),
        category: z.string().trim().max(80).optional(),
        weightKg: z.coerce.number().min(0.1).max(10000),
        dimensionsCm: z
          .object({
            l: z.coerce.number().min(0).optional(),
            w: z.coerce.number().min(0).optional(),
            h: z.coerce.number().min(0).optional(),
          })
          .strict()
          .optional(),
        declaredValue: z.coerce.number().min(0).optional(),
        quantity: z.coerce.number().int().min(1).optional(),
        fragile: z.boolean().optional(),
      })
      .strict(),
    serviceType: z.enum(SERVICE_TYPES).default('standard'),
    paymentMode: z.enum(PAYMENT_MODES).default('cod'),
    pricing: z
      .object({
        deliveryFee: z.coerce.number().min(0).optional(),
        codAmount: z.coerce.number().min(0).optional(),
        discount: z.coerce.number().min(0).optional(),
      })
      .strict()
      .optional(),
    estimatedDeliveryAt: z.string().datetime().optional(),
    fulfillmentType: z.enum(FULFILLMENT_TYPES).default('courier'),
    inventoryItems: z
      .array(
        z
          .object({
            inventoryId: objectIdSchema,
            quantity: z.coerce.number().int().min(1),
          })
          .strict()
      )
      .max(50)
      .optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const updateShipmentBodySchema = z
  .object({
    originBranchId: objectIdSchema.nullable().optional(),
    destinationBranchId: objectIdSchema.nullable().optional(),
    sender: partyInputSchema.partial().optional(),
    recipient: partyInputSchema.partial().optional(),
    parcel: z
      .object({
        description: z.string().trim().min(2).max(300).optional(),
        category: z.string().trim().max(80).optional(),
        weightKg: z.coerce.number().min(0.1).max(10000).optional(),
        dimensionsCm: z
          .object({
            l: z.coerce.number().min(0).optional(),
            w: z.coerce.number().min(0).optional(),
            h: z.coerce.number().min(0).optional(),
          })
          .strict()
          .optional(),
        declaredValue: z.coerce.number().min(0).optional(),
        quantity: z.coerce.number().int().min(1).optional(),
        fragile: z.boolean().optional(),
      })
      .strict()
      .optional(),
    serviceType: z.enum(SERVICE_TYPES).optional(),
    paymentMode: z.enum(PAYMENT_MODES).optional(),
    pricing: z
      .object({
        deliveryFee: z.coerce.number().min(0).optional(),
        codAmount: z.coerce.number().min(0).optional(),
        discount: z.coerce.number().min(0).optional(),
      })
      .strict()
      .optional(),
    estimatedDeliveryAt: z.string().datetime().nullable().optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const assignShipmentBodySchema = z
  .object({
    originBranchId: objectIdSchema.nullable().optional(),
    destinationBranchId: objectIdSchema.nullable().optional(),
    currentWarehouseId: objectIdSchema.nullable().optional(),
    assignedAgentId: objectIdSchema.nullable().optional(),
    assignedVehicleId: objectIdSchema.nullable().optional(),
  })
  .strict();

export const updateShipmentStatusBodySchema = z
  .object({
    status: z.enum(SHIPMENT_STATUSES),
    locationLabel: z.string().trim().max(150).optional(),
    description: z.string().trim().max(500).optional(),
    failureReason: z.string().trim().max(300).optional(),
    branchId: objectIdSchema.nullable().optional(),
    warehouseId: objectIdSchema.nullable().optional(),
  })
  .strict();

export const reserveShipmentInventoryBodySchema = z
  .object({
    warehouseId: objectIdSchema.optional(),
    items: z
      .array(
        z
          .object({
            inventoryId: objectIdSchema,
            quantity: z.coerce.number().int().min(1),
          })
          .strict()
      )
      .min(1, 'At least one inventory item is required')
      .max(50),
  })
  .strict();
