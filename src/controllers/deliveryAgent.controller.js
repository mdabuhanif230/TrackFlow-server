import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  createDeliveryAgent as createDeliveryAgentRecord,
  getDeliveryAgentById,
  listDeliveryAgents as listDeliveryAgentRecords,
  updateDeliveryAgent as updateDeliveryAgentRecord,
  updateDeliveryAgentStatus as updateDeliveryAgentStatusRecord,
} from '../services/deliveryAgent.service.js';

export const listDeliveryAgents = asyncHandler(async (req, res) => {
  const { agents, meta } = await listDeliveryAgentRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery agents retrieved successfully',
    data: { agents },
    meta,
  });
});

export const getDeliveryAgent = asyncHandler(async (req, res) => {
  const result = await getDeliveryAgentById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery agent retrieved successfully',
    data: result,
  });
});

export const createDeliveryAgent = asyncHandler(async (req, res) => {
  const result = await createDeliveryAgentRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Delivery agent created successfully',
    data: result,
  });
});

export const updateDeliveryAgent = asyncHandler(async (req, res) => {
  const result = await updateDeliveryAgentRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery agent updated successfully',
    data: result,
  });
});

export const updateDeliveryAgentStatus = asyncHandler(async (req, res) => {
  const result = await updateDeliveryAgentStatusRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery agent status updated successfully',
    data: result,
  });
});
