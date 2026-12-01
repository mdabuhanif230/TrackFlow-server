import { Router } from 'express';
import {
  deleteNotification,
  getNotificationPreferences,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from '../controllers/notification.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ROLES } from '../constants/roles.js';
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  updateNotificationPreferencesBodySchema,
} from '../validators/notification.validator.js';

const router = Router();

router.use(authenticate, (req, _res, next) => {
  req.isSuperAdmin = req.user.role === ROLES.SUPER_ADMIN;
  req.tenantId = req.user.companyId ? String(req.user.companyId) : null;
  next();
});

router.get('/', validate({ query: listNotificationsQuerySchema }), listNotifications);
router.get('/preferences', getNotificationPreferences);
router.patch(
  '/preferences',
  validate({ body: updateNotificationPreferencesBodySchema }),
  updateNotificationPreferences
);
router.patch('/read-all', markAllNotificationsRead);
router.patch('/:id/read', validate({ params: notificationIdParamSchema }), markNotificationRead);
router.delete('/:id', validate({ params: notificationIdParamSchema }), deleteNotification);

export default router;
