import mongoose from 'mongoose';

export const ROUTE_STOP_STATUSES = Object.freeze([
  'Pending',
  'Arrived',
  'Completed',
  'Failed',
  'Skipped',
]);

export const ROUTE_DISTANCE_SOURCES = Object.freeze([
  'unavailable',
  'mapbox',
  'dev_fallback',
]);

const routeStopSchema = new mongoose.Schema(
  {
    sequence: {
      type: Number,
      required: true,
      min: 1,
    },
    shipmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shipment',
      default: null,
    },
    trackingNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    recipientName: {
      type: String,
      trim: true,
      default: '',
    },
    addressLabel: {
      type: String,
      required: [true, 'Stop address label is required'],
      trim: true,
      maxlength: 250,
    },
    coordinates: {
      type: [Number],
      default: undefined,
    },
    status: {
      type: String,
      enum: ROUTE_STOP_STATUSES,
      default: 'Pending',
    },
    arrivedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
  },
  { _id: true }
);

const deliveryRouteSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: [true, 'Branch ID is required'],
    },
    tripId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryTrip',
      default: null,
    },
    name: {
      type: String,
      required: [true, 'Route name is required'],
      trim: true,
      maxlength: 120,
    },
    stops: {
      type: [routeStopSchema],
      default: [],
    },
    estimatedDistanceKm: {
      type: Number,
      default: null,
      min: 0,
    },
    estimatedDurationMin: {
      type: Number,
      default: null,
      min: 0,
    },
    distanceSource: {
      type: String,
      enum: ROUTE_DISTANCE_SOURCES,
      default: 'unavailable',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
    toObject: { virtuals: true },
  }
);

deliveryRouteSchema.virtual('progress').get(function progress() {
  const total = this.stops?.length || 0;
  const completed = (this.stops || []).filter((s) => s.status === 'Completed').length;
  const failed = (this.stops || []).filter((s) => s.status === 'Failed').length;
  const skipped = (this.stops || []).filter((s) => s.status === 'Skipped').length;
  const pending = total - completed - failed - skipped;
  return {
    totalStops: total,
    completedStops: completed,
    failedStops: failed,
    skippedStops: skipped,
    pendingStops: Math.max(0, pending),
    percentComplete: total > 0 ? Math.round(((completed + failed + skipped) / total) * 100) : 0,
  };
});

deliveryRouteSchema.index({ companyId: 1, branchId: 1, createdAt: -1 });
deliveryRouteSchema.index({ companyId: 1, tripId: 1 });

export const DeliveryRoute =
  mongoose.models.DeliveryRoute || mongoose.model('DeliveryRoute', deliveryRouteSchema);
