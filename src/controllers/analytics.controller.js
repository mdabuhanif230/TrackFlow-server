import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  getDashboardOverview,
  getDeliveryAnalytics as getDeliveryAnalyticsData,
  getFinancialAnalytics as getFinancialAnalyticsData,
  getFleetAnalytics as getFleetAnalyticsData,
  getPlatformOverview,
  getShipmentAnalytics as getShipmentAnalyticsData,
  getWarehouseAnalytics as getWarehouseAnalyticsData,
} from '../services/analytics.service.js';

export const getOverview = asyncHandler(async (req, res) => {
  const overview = await getDashboardOverview(req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Dashboard overview retrieved',
    data: overview,
  });
});

export const getPlatformStats = asyncHandler(async (_req, res) => {
  const overview = await getPlatformOverview();
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Platform overview retrieved',
    data: overview,
  });
});

export const getShipmentAnalytics = asyncHandler(async (req, res) => {
  const data = await getShipmentAnalyticsData(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Shipment analytics retrieved',
    data,
  });
});

export const getDeliveryAnalytics = asyncHandler(async (req, res) => {
  const data = await getDeliveryAnalyticsData(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Delivery analytics retrieved',
    data,
  });
});

export const getWarehouseAnalytics = asyncHandler(async (req, res) => {
  const data = await getWarehouseAnalyticsData(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Warehouse analytics retrieved',
    data,
  });
});

export const getFinancialAnalytics = asyncHandler(async (req, res) => {
  const data = await getFinancialAnalyticsData(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Financial analytics retrieved',
    data,
  });
});

export const getFleetAnalytics = asyncHandler(async (req, res) => {
  const data = await getFleetAnalyticsData(req, req.validatedQuery || req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Fleet analytics retrieved',
    data,
  });
});
