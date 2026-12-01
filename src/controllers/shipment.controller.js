import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  assignShipment as assignShipmentRecord,
  createShipment as createShipmentRecord,
  getShipmentById,
  listShipments as listShipmentRecords,
  reserveShipmentInventory as reserveShipmentInventoryRecord,
  updateShipment as updateShipmentRecord,
  updateShipmentStatus as updateShipmentStatusRecord,
} from '../services/shipment.service.js';

export const listShipments = asyncHandler(async (req, res) => {
  const { shipments, meta } = await listShipmentRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipments retrieved successfully',
    data: { shipments },
    meta,
  });
});

export const getShipment = asyncHandler(async (req, res) => {
  const result = await getShipmentById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipment retrieved successfully',
    data: result,
  });
});

export const createShipment = asyncHandler(async (req, res) => {
  const result = await createShipmentRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Shipment created successfully',
    data: result,
  });
});

export const updateShipment = asyncHandler(async (req, res) => {
  const result = await updateShipmentRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipment updated successfully',
    data: result,
  });
});

export const assignShipment = asyncHandler(async (req, res) => {
  const result = await assignShipmentRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipment assignments updated successfully',
    data: result,
  });
});

export const updateShipmentStatus = asyncHandler(async (req, res) => {
  const result = await updateShipmentStatusRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipment status updated successfully',
    data: result,
  });
});

export const reserveShipmentInventory = asyncHandler(async (req, res) => {
  const result = await reserveShipmentInventoryRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Inventory reserved for shipment successfully',
    data: result,
  });
});
