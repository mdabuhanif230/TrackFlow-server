import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  addSettlementAdjustment as addAdjustmentRecord,
  approveSettlement as approveSettlementRecord,
  createSettlement as createSettlementRecord,
  getMerchantBalance as getMerchantBalanceRecord,
  getSettlementById,
  listSettlements as listSettlementRecords,
  markSettlementPaid as markPaidRecord,
} from '../services/settlement.service.js';

export const getMerchantBalance = asyncHandler(async (req, res) => {
  const result = await getMerchantBalanceRecord(req.params.customerId, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Merchant balance retrieved successfully',
    data: result,
  });
});

export const listSettlements = asyncHandler(async (req, res) => {
  const { settlements, meta } = await listSettlementRecords(
    req,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Settlements retrieved successfully',
    data: { settlements },
    meta,
  });
});

export const getSettlement = asyncHandler(async (req, res) => {
  const result = await getSettlementById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Settlement retrieved successfully',
    data: result,
  });
});

export const createSettlement = asyncHandler(async (req, res) => {
  const result = await createSettlementRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Settlement created successfully',
    data: result,
  });
});

export const addSettlementAdjustment = asyncHandler(async (req, res) => {
  const result = await addAdjustmentRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Settlement adjustment recorded',
    data: result,
  });
});

export const approveSettlement = asyncHandler(async (req, res) => {
  const result = await approveSettlementRecord(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Settlement approved successfully',
    data: result,
  });
});

export const markSettlementPaid = asyncHandler(async (req, res) => {
  const result = await markPaidRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Settlement marked as paid',
    data: result,
  });
});
