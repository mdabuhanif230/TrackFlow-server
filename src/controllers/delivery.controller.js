import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  completeDelivery as completeDeliveryRecord,
  failDelivery as failDeliveryRecord,
  getOperationsSummary as getOpsSummaryRecord,
  getPodFileForShipment,
  listDeliveries as listDeliveryRecords,
  rescheduleDelivery as rescheduleDeliveryRecord,
  returnDelivery as returnDeliveryRecord,
  startDelivery as startDeliveryRecord,
} from '../services/delivery.service.js';

export const listDeliveries = asyncHandler(async (req, res) => {
  const { deliveries, meta } = await listDeliveryRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Deliveries retrieved successfully',
    data: { deliveries },
    meta,
  });
});

export const getOperationsSummary = asyncHandler(async (req, res) => {
  const result = await getOpsSummaryRecord(req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Operations summary retrieved successfully',
    data: result,
  });
});

export const startDelivery = asyncHandler(async (req, res) => {
  const result = await startDeliveryRecord(req.params.shipmentId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery started successfully',
    data: result,
  });
});

export const completeDelivery = asyncHandler(async (req, res) => {
  const result = await completeDeliveryRecord(req.params.shipmentId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery completed successfully',
    data: result,
  });
});

export const failDelivery = asyncHandler(async (req, res) => {
  const result = await failDeliveryRecord(req.params.shipmentId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery failure recorded',
    data: result,
  });
});

export const rescheduleDelivery = asyncHandler(async (req, res) => {
  const result = await rescheduleDeliveryRecord(req.params.shipmentId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery rescheduled successfully',
    data: result,
  });
});

export const returnDelivery = asyncHandler(async (req, res) => {
  const result = await returnDeliveryRecord(req.params.shipmentId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipment returned to warehouse successfully',
    data: result,
  });
});

export const getPodFile = asyncHandler(async (req, res) => {
  const { fullPath, mimeType } = await getPodFileForShipment(req.params.shipmentId, req);
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.sendFile(fullPath);
});
