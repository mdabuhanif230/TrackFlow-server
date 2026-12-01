import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  deleteNotification as deleteNotificationRecord,
  getNotificationPreferences as getPrefsRecord,
  listNotifications as listNotificationRecords,
  markAllNotificationsRead as markAllReadRecords,
  markNotificationRead as markReadRecord,
  updateNotificationPreferences as updatePrefsRecord,
} from '../services/notification.service.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const { notifications, unreadCount, meta } = await listNotificationRecords(
    req,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Notifications retrieved successfully',
    data: { notifications, unreadCount },
    meta,
  });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const notification = await markReadRecord(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Notification marked as read',
    data: { notification },
  });
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const result = await markAllReadRecords(req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'All notifications marked as read',
    data: result,
  });
});

export const deleteNotification = asyncHandler(async (req, res) => {
  const result = await deleteNotificationRecord(req.params.id, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Notification deleted',
    data: result,
  });
});

export const getNotificationPreferences = asyncHandler(async (req, res) => {
  const result = await getPrefsRecord(req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Notification preferences retrieved',
    data: result,
  });
});

export const updateNotificationPreferences = asyncHandler(async (req, res) => {
  const result = await updatePrefsRecord(req.body, req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Notification preferences updated',
    data: result,
  });
});
