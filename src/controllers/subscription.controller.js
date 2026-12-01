import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  applySubscriptionChange,
  cancelCompanySubscription,
  createPlan as createPlanRecord,
  getAdminSubscriptionOverview,
  getCompanySubscriptionAndUsage,
  listPlans as listPlanRecords,
  updatePlan as updatePlanRecord,
} from '../services/subscription.service.js';

export const listPlans = asyncHandler(async (req, res) => {
  const result = await listPlanRecords(req, req.query.includeInactive === 'true');
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Subscription plans retrieved',
    data: result,
  });
});

export const createPlan = asyncHandler(async (req, res) => {
  const result = await createPlanRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Subscription plan created',
    data: result,
  });
});

export const updatePlan = asyncHandler(async (req, res) => {
  const result = await updatePlanRecord(req.params.id, req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Subscription plan updated',
    data: result,
  });
});

export const getCurrentSubscription = asyncHandler(async (req, res) => {
  const result = await getCompanySubscriptionAndUsage(req.tenantId);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Current subscription retrieved',
    data: result,
  });
});

export const changeCurrentSubscription = asyncHandler(async (req, res) => {
  const result = await applySubscriptionChange(req.tenantId, req.body, req, false);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Subscription updated successfully',
    data: result,
  });
});

export const cancelCurrentSubscription = asyncHandler(async (req, res) => {
  const result = await cancelCompanySubscription(req.tenantId, req.body?.reason, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Subscription cancelled',
    data: result,
  });
});

export const getAdminOverview = asyncHandler(async (_req, res) => {
  const result = await getAdminSubscriptionOverview();
  return sendSuccess(res, {
    statusCode: 200,
    message: 'SaaS subscription overview retrieved',
    data: result,
  });
});

export const getCompanySubscriptionByAdmin = asyncHandler(async (req, res) => {
  const result = await getCompanySubscriptionAndUsage(req.params.companyId);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company subscription retrieved',
    data: result,
  });
});

export const assignCompanySubscription = asyncHandler(async (req, res) => {
  const result = await applySubscriptionChange(req.params.companyId, req.body, req, true);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company subscription assigned',
    data: result,
  });
});
