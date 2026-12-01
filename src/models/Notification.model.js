import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = Object.freeze([
  'low_stock',
  'stock_adjustment',
  'stock_transfer',
  'shipment_status',
  'shipment_location',
  'delivery_assigned',
  'payment_completed',
  'payment_failed',
  'cod_collected',
  'cod_submitted',
  'cod_reconciled',
  'settlement_created',
  'settlement_approved',
  'settlement_paid',
  'refund_updated',
  'invoice_generated',
  'invoice_overdue',
  'subscription_updated',
  'usage_limit',
  'system_alert',
]);

export const NOTIFICATION_CATEGORIES = Object.freeze([
  'shipment',
  'delivery',
  'inventory',
  'payment',
  'cod',
  'settlement',
  'subscription',
  'system',
]);

export const NOTIFICATION_SEVERITIES = Object.freeze(['info', 'warning', 'success', 'error']);

const notificationSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      default: null,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Recipient user ID is required'],
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: [true, 'Notification type is required'],
    },
    category: {
      type: String,
      enum: NOTIFICATION_CATEGORIES,
      default: 'system',
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      maxlength: [160, 'Title cannot exceed 160 characters'],
    },
    message: {
      type: String,
      required: [true, 'Message is required'],
      trim: true,
      maxlength: [500, 'Message cannot exceed 500 characters'],
    },
    severity: {
      type: String,
      enum: NOTIFICATION_SEVERITIES,
      default: 'info',
    },
    resourceType: {
      type: String,
      enum: [
        'Inventory',
        'Shipment',
        'DeliveryAgent',
        'Warehouse',
        'Payment',
        'Settlement',
        'Invoice',
        'Refund',
        'Subscription',
        'System',
      ],
      default: 'System',
    },
    resourceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    dedupKey: {
      type: String,
      trim: true,
      default: undefined,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ companyId: 1, createdAt: -1 });
notificationSchema.index({ companyId: 1, userId: 1, category: 1, createdAt: -1 });
notificationSchema.index(
  { userId: 1, dedupKey: 1 },
  { unique: true, partialFilterExpression: { dedupKey: { $type: 'string' } } }
);

export const Notification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
