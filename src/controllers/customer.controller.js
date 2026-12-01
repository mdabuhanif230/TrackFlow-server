import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  createCustomer as createCustomerRecord,
  getCustomerDetails,
  listCustomers as listCustomerRecords,
  updateCustomer as updateCustomerRecord,
  updateCustomerStatus as updateCustomerStatusRecord,
} from '../services/customer.service.js';

export const listCustomers = asyncHandler(async (req, res) => {
  const { customers, meta } = await listCustomerRecords(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Customers retrieved successfully',
    data: { customers },
    meta,
  });
});

export const getCustomer = asyncHandler(async (req, res) => {
  const details = await getCustomerDetails(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Customer retrieved successfully',
    data: details,
  });
});

export const createCustomer = asyncHandler(async (req, res) => {
  const customer = await createCustomerRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Customer created successfully',
    data: { customer },
  });
});

export const updateCustomer = asyncHandler(async (req, res) => {
  const customer = await updateCustomerRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Customer updated successfully',
    data: { customer },
  });
});

export const updateCustomerStatus = asyncHandler(async (req, res) => {
  const customer = await updateCustomerStatusRecord(req.params.id, req.body.status, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Customer status updated successfully',
    data: { customer },
  });
});
