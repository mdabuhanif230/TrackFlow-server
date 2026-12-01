import { z } from 'zod';
import { INVENTORY_STATUSES, INVENTORY_UNITS } from '../models/Inventory.model.js';
import { INVENTORY_TRANSACTION_TYPES } from '../models/InventoryTransaction.model.js';

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID format');

export const inventoryIdParamSchema = z.object({
  id: objectIdString,
});

export const listInventoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  warehouseId: objectIdString.optional(),
  category: z.string().trim().max(80).optional(),
  status: z.enum(INVENTORY_STATUSES).optional(),
  lowStock: z.enum(['true', 'false']).optional(),
  sortBy: z.enum(['createdAt', 'name', 'sku', 'quantityOnHand', 'minStockLevel']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  companyId: objectIdString.optional(),
});

export const createInventoryBodySchema = z.object({
  warehouseId: objectIdString,
  customerId: objectIdString.nullable().optional(),
  sku: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  quantityOnHand: z.coerce.number().int().min(0).default(0),
  damagedQuantity: z.coerce.number().int().min(0).default(0),
  minStockLevel: z.coerce.number().int().min(0).default(10),
  unit: z.enum(INVENTORY_UNITS).default('pcs'),
  unitWeightKg: z.coerce.number().min(0).default(0),
  binLocation: z.string().trim().max(40).optional(),
  status: z.enum(INVENTORY_STATUSES).default('active'),
  notes: z.string().trim().max(500).optional(),
});

export const updateInventoryBodySchema = z
  .object({
    customerId: objectIdString.nullable().optional(),
    name: z.string().trim().min(2).max(150).optional(),
    description: z.string().trim().max(1000).optional(),
    category: z.string().trim().min(1).max(80).optional(),
    minStockLevel: z.coerce.number().int().min(0).optional(),
    unit: z.enum(INVENTORY_UNITS).optional(),
    unitWeightKg: z.coerce.number().min(0).optional(),
    binLocation: z.string().trim().max(40).optional(),
    status: z.enum(INVENTORY_STATUSES).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const adjustStockBodySchema = z.object({
  adjustmentType: z.enum([
    'stock_in',
    'stock_out',
    'adjustment_in',
    'adjustment_out',
    'mark_damaged',
    'recover_damaged',
  ]),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  notes: z.string().trim().max(500).optional(),
});

export const transferStockBodySchema = z.object({
  sourceInventoryId: objectIdString,
  destinationWarehouseId: objectIdString,
  quantity: z.coerce.number().int().min(1, 'Transfer quantity must be at least 1'),
  notes: z.string().trim().max(500).optional(),
});

export const listInventoryTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  warehouseId: objectIdString.optional(),
  inventoryId: objectIdString.optional(),
  shipmentId: objectIdString.optional(),
  transactionType: z.enum(INVENTORY_TRANSACTION_TYPES).optional(),
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  companyId: objectIdString.optional(),
});
