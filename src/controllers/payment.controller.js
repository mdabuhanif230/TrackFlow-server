import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { getProviderConfigurationStatus } from '../services/providers/paymentProvider.js';
import {
  collectCod as collectCodRecord,
  createPayment as createPaymentRecord,
  createPaymentDispute as createDisputeRecord,
  disputeCod as disputeCodRecord,
  getCodOverview as getCodOverviewRecord,
  getPaymentById,
  handleProviderWebhook,
  listPayments as listPaymentRecords,
  listRefundsDisputes as listRefundsRecords,
  reconcileCod as reconcileCodRecord,
  requestRefund as requestRefundRecord,
  reviewRefundDispute as reviewRefundRecord,
  submitCod as submitCodRecord,
  updatePaymentStatus as updatePaymentStatusRecord,
} from '../services/payment.service.js';

export const getPaymentProviders = asyncHandler(async (_req, res) => {
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Payment provider status retrieved',
    data: { providers: getProviderConfigurationStatus() },
  });
});

export const listPayments = asyncHandler(async (req, res) => {
  const { payments, meta } = await listPaymentRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Payments retrieved successfully',
    data: { payments },
    meta,
  });
});

export const getPayment = asyncHandler(async (req, res) => {
  const result = await getPaymentById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Payment retrieved successfully',
    data: result,
  });
});

export const createPayment = asyncHandler(async (req, res) => {
  const result = await createPaymentRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Payment created successfully',
    data: result,
  });
});

export const updatePaymentStatus = asyncHandler(async (req, res) => {
  const result = await updatePaymentStatusRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Payment status updated successfully',
    data: result,
  });
});

export const processProviderWebhook = asyncHandler(async (req, res) => {
  const signature = req.headers['x-trackflow-signature'] || '';
  const result = await handleProviderWebhook(req.params.provider, req.body, signature);
  return sendSuccess(res, {
    statusCode: 200,
    message: result.idempotentReplay
      ? 'Payment webhook already processed (idempotent replay)'
      : 'Payment webhook processed',
    data: result,
  });
});

export const getCodOverview = asyncHandler(async (req, res) => {
  const { records, summary, meta } = await getCodOverviewRecord(
    req,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'COD overview retrieved successfully',
    data: { records, summary },
    meta,
  });
});

export const collectCod = asyncHandler(async (req, res) => {
  const result = await collectCodRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'COD collected successfully',
    data: result,
  });
});

export const submitCod = asyncHandler(async (req, res) => {
  const result = await submitCodRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'COD submitted for reconciliation',
    data: result,
  });
});

export const reconcileCod = asyncHandler(async (req, res) => {
  const result = await reconcileCodRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'COD reconciled successfully',
    data: result,
  });
});

export const disputeCod = asyncHandler(async (req, res) => {
  const result = await disputeCodRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'COD dispute recorded',
    data: result,
  });
});

export const listRefundsDisputes = asyncHandler(async (req, res) => {
  const { records, meta } = await listRefundsRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Refunds and disputes retrieved',
    data: { records },
    meta,
  });
});

export const requestRefund = asyncHandler(async (req, res) => {
  const result = await requestRefundRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Refund request created',
    data: result,
  });
});

export const createDispute = asyncHandler(async (req, res) => {
  const result = await createDisputeRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Payment dispute created',
    data: result,
  });
});

export const reviewRefundDispute = asyncHandler(async (req, res) => {
  const result = await reviewRefundRecord(req.params.refundId, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Refund/dispute review recorded',
    data: result,
  });
});
