import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { getPublicTrackingInfo } from '../services/tracking.service.js';

export const getPublicTracking = asyncHandler(async (req, res) => {
  const tracking = await getPublicTrackingInfo(req.params.trackingNumber);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Tracking information retrieved',
    data: { tracking },
  });
});
