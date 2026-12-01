import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  addShipmentsToTrip as addShipmentsRecord,
  assignTripResources as assignTripRecord,
  createTrip as createTripRecord,
  getTripById,
  listTrips as listTripRecords,
  removeShipmentsFromTrip as removeShipmentsRecord,
  updateTripStatus as updateTripStatusRecord,
} from '../services/trip.service.js';

export const listTrips = asyncHandler(async (req, res) => {
  const { trips, meta } = await listTripRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery trips retrieved successfully',
    data: { trips },
    meta,
  });
});

export const getTrip = asyncHandler(async (req, res) => {
  const result = await getTripById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery trip retrieved successfully',
    data: result,
  });
});

export const createTrip = asyncHandler(async (req, res) => {
  const result = await createTripRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Delivery trip created successfully',
    data: result,
  });
});

export const assignTrip = asyncHandler(async (req, res) => {
  const result = await assignTripRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Trip resources assigned successfully',
    data: result,
  });
});

export const addTripShipments = asyncHandler(async (req, res) => {
  const result = await addShipmentsRecord(req.params.id, req.body.shipmentIds, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipments added to trip successfully',
    data: result,
  });
});

export const removeTripShipments = asyncHandler(async (req, res) => {
  const result = await removeShipmentsRecord(req.params.id, req.body.shipmentIds, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipments removed from trip successfully',
    data: result,
  });
});

export const updateTripStatus = asyncHandler(async (req, res) => {
  const result = await updateTripStatusRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Trip status updated successfully',
    data: result,
  });
});
