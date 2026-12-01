import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  cancelInvoice as cancelInvoiceRecord,
  createInvoice as createInvoiceRecord,
  getInvoiceById,
  listInvoices as listInvoiceRecords,
  recordInvoicePayment as recordInvoicePaymentRecord,
} from '../services/invoice.service.js';

export const listInvoices = asyncHandler(async (req, res) => {
  const { invoices, meta } = await listInvoiceRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Invoices retrieved successfully',
    data: { invoices },
    meta,
  });
});

export const getInvoice = asyncHandler(async (req, res) => {
  const result = await getInvoiceById(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Invoice retrieved successfully',
    data: result,
  });
});

export const createInvoice = asyncHandler(async (req, res) => {
  const result = await createInvoiceRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Invoice generated successfully',
    data: result,
  });
});

export const recordInvoicePayment = asyncHandler(async (req, res) => {
  const result = await recordInvoicePaymentRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Invoice payment recorded',
    data: result,
  });
});

export const cancelInvoice = asyncHandler(async (req, res) => {
  const result = await cancelInvoiceRecord(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Invoice cancelled successfully',
    data: result,
  });
});
