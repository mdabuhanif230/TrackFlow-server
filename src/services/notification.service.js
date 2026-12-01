import { Notification } from '../models/Notification.model.js';
import { User } from '../models/User.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { emitToUser } from './realtime.service.js';

const TYPE_CATEGORY_MAP = {
  low_stock: 'inventory',
  stock_adjustment: 'inventory',
  stock_transfer: 'inventory',
  shipment_status: 'shipment',
  shipment_location: 'shipment',
  delivery_assigned: 'delivery',
  payment_completed: 'payment',
  payment_failed: 'payment',
  refund_updated: 'payment',
  invoice_generated: 'payment',
  invoice_overdue: 'payment',
  cod_collected: 'cod',
  cod_submitted: 'cod',
  cod_reconciled: 'cod',
  settlement_created: 'settlement',
  settlement_approved: 'settlement',
  settlement_paid: 'settlement',
  subscription_updated: 'subscription',
  usage_limit: 'subscription',
  system_alert: 'system',
};

export async function notifyUsers({
  companyId = null,
  userIds = [],
  type,
  category = null,
  title,
  message,
  severity = 'info',
  resourceType = 'System',
  resourceId = null,
  dedupKey = null,
  metadata = {},
}) {
  const uniqueIds = [...new Set(userIds.filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return [];

  const resolvedCategory = category || TYPE_CATEGORY_MAP[type] || 'system';
  const users = await User.find({ _id: { $in: uniqueIds } }).select('notificationPreferences');
  const prefsMap = new Map(users.map((u) => [String(u._id), u.notificationPreferences]));

  const created = [];
  for (const uid of uniqueIds) {
    try {
      const prefs = prefsMap.get(uid);
      if (prefs) {
        if (prefs.inAppEnabled === false) continue;
        if (prefs.categories && prefs.categories[resolvedCategory] === false) continue;
      }

      if (dedupKey) {
        const existing = await Notification.findOne({ userId: uid, dedupKey });
        if (existing) {
          continue;
        }
      }

      const doc = await Notification.create({
        companyId,
        userId: uid,
        type,
        category: resolvedCategory,
        title,
        message,
        severity,
        resourceType,
        resourceId,
        dedupKey: dedupKey || undefined,
        metadata,
      });

      const json = doc.toJSON();
      created.push(json);
      emitToUser(uid, 'notification:new', { notification: json });
    } catch (error) {
      // Ignore duplicate dedupKey race condition (Mongo E11000)
      if (error?.code !== 11000) {
        throw error;
      }
    }
  }

  return created;
}

export async function notifyCompanyRoles({
  companyId,
  roles = [ROLES.COMPANY_ADMIN],
  warehouseId = null,
  branchId = null,
  excludeUserId = null,
  ...rest
}) {
  if (!companyId) return [];

  const users = await User.find({
    companyId,
    role: { $in: roles },
    isActive: true,
  }).select('_id role assignedWarehouseIds assignedBranchIds');

  const eligibleUserIds = users
    .filter((u) => {
      if (excludeUserId && String(u._id) === String(excludeUserId)) return false;
      if (
        warehouseId &&
        u.role === ROLES.WAREHOUSE_MANAGER &&
        !(u.assignedWarehouseIds || []).map(String).includes(String(warehouseId))
      ) {
        return false;
      }
      if (
        branchId &&
        u.role === ROLES.BRANCH_MANAGER &&
        !(u.assignedBranchIds || []).map(String).includes(String(branchId))
      ) {
        return false;
      }
      return true;
    })
    .map((u) => u._id);

  return notifyUsers({
    companyId,
    userIds: eligibleUserIds,
    ...rest,
  });
}

export async function listNotifications(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(query, ['createdAt'], 'createdAt');

  const baseFilter = { userId: req.user._id };
  if (!req.isSuperAdmin && req.tenantId) {
    baseFilter.companyId = req.tenantId;
  }

  const filter = { ...baseFilter };
  if (query.type) filter.type = query.type;
  if (query.category) filter.category = query.category;
  if (query.isRead === 'true' || query.isRead === true) filter.isRead = true;
  if (query.isRead === 'false' || query.isRead === false) filter.isRead = false;

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [{ title: searchRegex }, { message: searchRegex }];
  }

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort(sort).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...baseFilter, isRead: false }),
  ]);

  return {
    notifications: notifications.map((n) => n.toJSON()),
    unreadCount,
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function markNotificationRead(notificationId, req) {
  const notification = await Notification.findById(notificationId);
  if (!notification) {
    throw new AppError('Notification not found', 404, [], 'NOT_FOUND');
  }

  if (String(notification.userId) !== String(req.user._id)) {
    throw new AppError('Notification not found', 404, [], 'NOT_FOUND');
  }

  if (
    !req.isSuperAdmin &&
    notification.companyId &&
    String(notification.companyId) !== String(req.tenantId)
  ) {
    throw new AppError('Notification not found', 404, [], 'NOT_FOUND');
  }

  if (!notification.isRead) {
    notification.isRead = true;
    notification.readAt = new Date();
    await notification.save();
  }

  return notification.toJSON();
}

export async function markAllNotificationsRead(req) {
  const filter = { userId: req.user._id, isRead: false };
  if (!req.isSuperAdmin && req.tenantId) {
    filter.companyId = req.tenantId;
  }

  const result = await Notification.updateMany(filter, {
    $set: { isRead: true, readAt: new Date() },
  });

  return { modifiedCount: result.modifiedCount || 0 };
}

export async function deleteNotification(notificationId, req) {
  const notification = await Notification.findById(notificationId);
  if (!notification || String(notification.userId) !== String(req.user._id)) {
    throw new AppError('Notification not found', 404, [], 'NOT_FOUND');
  }
  if (
    !req.isSuperAdmin &&
    notification.companyId &&
    String(notification.companyId) !== String(req.tenantId)
  ) {
    throw new AppError('Notification not found', 404, [], 'NOT_FOUND');
  }
  await Notification.deleteOne({ _id: notification._id });
  return { deletedId: String(notification._id) };
}

export async function getNotificationPreferences(req) {
  const user = await User.findById(req.user._id).select('notificationPreferences');
  return {
    preferences: user?.notificationPreferences || {
      emailEnabled: true,
      inAppEnabled: true,
      categories: {
        shipment: true,
        delivery: true,
        inventory: true,
        payment: true,
        cod: true,
        settlement: true,
        subscription: true,
        system: true,
      },
    },
  };
}

export async function updateNotificationPreferences(payload, req) {
  const user = await User.findById(req.user._id);
  const current = user.notificationPreferences?.toObject?.() || user.notificationPreferences || {};
  user.notificationPreferences = {
    emailEnabled: payload.emailEnabled ?? current.emailEnabled ?? true,
    inAppEnabled: payload.inAppEnabled ?? current.inAppEnabled ?? true,
    categories: {
      ...(current.categories || {}),
      ...(payload.categories || {}),
    },
  };
  await user.save();
  return { preferences: user.notificationPreferences };
}
