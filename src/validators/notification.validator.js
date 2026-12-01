import { z } from 'zod';
import { NOTIFICATION_CATEGORIES, NOTIFICATION_TYPES } from '../models/Notification.model.js';

export const notificationIdParamSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid notification ID format'),
});

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  type: z.enum(NOTIFICATION_TYPES).optional(),
  category: z.enum(NOTIFICATION_CATEGORIES).optional(),
  isRead: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(100).optional(),
});

export const updateNotificationPreferencesBodySchema = z
  .object({
    emailEnabled: z.boolean().optional(),
    inAppEnabled: z.boolean().optional(),
    categories: z
      .object({
        shipment: z.boolean().optional(),
        delivery: z.boolean().optional(),
        inventory: z.boolean().optional(),
        payment: z.boolean().optional(),
        cod: z.boolean().optional(),
        settlement: z.boolean().optional(),
        subscription: z.boolean().optional(),
        system: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
