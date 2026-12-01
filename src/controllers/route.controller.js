import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  addStopToRoute as addStopRecord,
  createRoute as createRouteRecord,
  getRouteById,
  listRoutes as listRouteRecords,
  reorderRouteStops as reorderStopsRecord,
  updateRouteStopStatus as updateStopStatusRecord,
} from '../services/route.service.js';

export const listRoutes = asyncHandler(async (req, res) => {
  const { routes, meta } = await listRouteRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery routes retrieved successfully',
    data: { routes },
    meta,
  });
});

export const getRoute = asyncHandler(async (req, res) => {
  const result = await getRouteById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery route retrieved successfully',
    data: result,
  });
});

export const createRoute = asyncHandler(async (req, res) => {
  const result = await createRouteRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Delivery route created successfully',
    data: result,
  });
});

export const addRouteStop = asyncHandler(async (req, res) => {
  const result = await addStopRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Stop added to route successfully',
    data: result,
  });
});

export const reorderRouteStops = asyncHandler(async (req, res) => {
  const result = await reorderStopsRecord(req.params.id, req.body.stopIds, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Route stops reordered successfully',
    data: result,
  });
});

export const updateRouteStopStatus = asyncHandler(async (req, res) => {
  const result = await updateStopStatusRecord(req.params.id, req.params.stopId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Route stop status updated successfully',
    data: result,
  });
});
