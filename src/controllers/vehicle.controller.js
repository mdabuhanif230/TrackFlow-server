import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  addVehicleMaintenance as addVehicleMaintenanceRecord,
  createVehicle as createVehicleRecord,
  getVehicleById,
  listVehicles as listVehicleRecords,
  updateVehicle as updateVehicleRecord,
  updateVehicleStatus as updateVehicleStatusRecord,
} from '../services/vehicle.service.js';

export const listVehicles = asyncHandler(async (req, res) => {
  const { vehicles, meta } = await listVehicleRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Vehicles retrieved successfully',
    data: { vehicles },
    meta,
  });
});

export const getVehicle = asyncHandler(async (req, res) => {
  const vehicle = await getVehicleById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Vehicle retrieved successfully',
    data: { vehicle },
  });
});

export const createVehicle = asyncHandler(async (req, res) => {
  const vehicle = await createVehicleRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Vehicle created successfully',
    data: { vehicle },
  });
});

export const updateVehicle = asyncHandler(async (req, res) => {
  const vehicle = await updateVehicleRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Vehicle updated successfully',
    data: { vehicle },
  });
});

export const updateVehicleStatus = asyncHandler(async (req, res) => {
  const vehicle = await updateVehicleStatusRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Vehicle status updated successfully',
    data: { vehicle },
  });
});

export const addMaintenanceRecord = asyncHandler(async (req, res) => {
  const vehicle = await addVehicleMaintenanceRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Maintenance record added',
    data: { vehicle },
  });
});
