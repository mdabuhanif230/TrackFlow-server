import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  adjustInventoryStock,
  createInventoryItem,
  getInventoryById,
  listInventory as listInventoryRecords,
  listInventoryTransactions as listInventoryTransactionRecords,
  transferInventoryStock,
  updateInventoryItem,
} from '../services/inventory.service.js';

export const listInventory = asyncHandler(async (req, res) => {
  const { items, summary, categories, meta } = await listInventoryRecords(
    req,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Inventory items retrieved successfully',
    data: { items, summary, categories },
    meta,
  });
});

export const listInventoryTransactions = asyncHandler(async (req, res) => {
  const { transactions, meta } = await listInventoryTransactionRecords(
    req,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Inventory transactions retrieved successfully',
    data: { transactions },
    meta,
  });
});

export const getInventory = asyncHandler(async (req, res) => {
  const result = await getInventoryById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Inventory item retrieved successfully',
    data: result,
  });
});

export const createInventory = asyncHandler(async (req, res) => {
  const result = await createInventoryItem(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Inventory item created successfully',
    data: result,
  });
});

export const updateInventory = asyncHandler(async (req, res) => {
  const result = await updateInventoryItem(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Inventory item updated successfully',
    data: result,
  });
});

export const adjustInventory = asyncHandler(async (req, res) => {
  const result = await adjustInventoryStock(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Inventory stock adjusted successfully',
    data: result,
  });
});

export const transferInventory = asyncHandler(async (req, res) => {
  const result = await transferInventoryStock(req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Inventory transferred successfully',
    data: result,
  });
});
