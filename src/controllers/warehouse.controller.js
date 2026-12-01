import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  createWarehouse as createWarehouseRecord,
  getWarehouseById,
  listWarehouses as listWarehouseRecords,
  updateWarehouse as updateWarehouseRecord,
  updateWarehouseStatus as updateWarehouseStatusRecord,
} from '../services/warehouse.service.js';

export const listWarehouses = asyncHandler(async (req, res) => {
  const { warehouses, meta } = await listWarehouseRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Warehouses retrieved successfully',
    data: { warehouses },
    meta,
  });
});

export const getWarehouse = asyncHandler(async (req, res) => {
  const result = await getWarehouseById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Warehouse retrieved successfully',
    data: result,
  });
});

export const createWarehouse = asyncHandler(async (req, res) => {
  const result = await createWarehouseRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Warehouse created successfully',
    data: result,
  });
});

export const updateWarehouse = asyncHandler(async (req, res) => {
  const result = await updateWarehouseRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Warehouse updated successfully',
    data: result,
  });
});

export const updateWarehouseStatus = asyncHandler(async (req, res) => {
  const result = await updateWarehouseStatusRecord(req.params.id, req.body.status, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Warehouse status updated successfully',
    data: result,
  });
});
