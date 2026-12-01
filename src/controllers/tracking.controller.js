import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  getAuthenticatedTrackingInfo,
  getPublicTrackingInfo,
  updateShipmentLocation as updateShipmentLocationRecord,
} from '../services/tracking.service.js';

export const getPublicTracking = asyncHandler(async (req, res) => {
  const tracking = await getPublicTrackingInfo(req.params.trackingNumber);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Tracking information retrieved',
    data: { tracking },
  });
});

export const getInternalTracking = asyncHandler(async (req, res) => {
  const result = await getAuthenticatedTrackingInfo(req.params.trackingNumber, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Authenticated tracking information retrieved',
    data: result,
  });
});

export const updateTrackingLocation = asyncHandler(async (req, res) => {
  const result = await updateShipmentLocationRecord(req.params.trackingNumber, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipment location updated successfully',
    data: result,
  });
});
