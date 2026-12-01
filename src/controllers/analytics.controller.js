import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { getDashboardOverview, getPlatformOverview } from '../services/analytics.service.js';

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
