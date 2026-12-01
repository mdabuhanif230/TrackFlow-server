import { Router } from 'express';
import { getPublicTracking } from '../controllers/tracking.controller.js';
import { trackingLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { trackingNumberParamSchema } from '../validators/shipment.validator.js';

const router = Router();

router.get(
  '/:trackingNumber',
  trackingLimiter,
  validate({ params: trackingNumberParamSchema }),
  getPublicTracking
);

export default router;
