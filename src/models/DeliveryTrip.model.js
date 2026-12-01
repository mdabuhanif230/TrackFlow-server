import mongoose from 'mongoose';

export const TRIP_STATUSES = Object.freeze([
  'Draft',
  'Planned',
  'Assigned',
  'Started',
  'In Progress',
  'Completed',
  'Cancelled',
]);

export const ACTIVE_TRIP_STATUSES = Object.freeze([
  'Assigned',
  'Started',
  'In Progress',
]);

export const TERMINAL_TRIP_STATUSES = Object.freeze(['Completed', 'Cancelled']);

export const TRIP_TRANSITIONS = Object.freeze({
  Draft: ['Planned', 'Assigned', 'Cancelled'],
  Planned: ['Assigned', 'Cancelled'],
  Assigned: ['Started', 'Cancelled'],
  Started: ['In Progress', 'Completed', 'Cancelled'],
  'In Progress': ['Completed', 'Cancelled'],
  Completed: [],
  Cancelled: [],
});

const tripEventSchema = new mongoose.Schema(
  {
    status: { type: String, enum: TRIP_STATUSES, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const tripAssignmentHistorySchema = new mongoose.Schema(
  {
    deliveryAgentId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryAgent', default: null },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle', default: null },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, default: Date.now },
    notes: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const deliveryTripSchema = new mongoose.Schema(
  {
    tripReference: {
      type: String,
      required: [true, 'Trip reference is required'],
      trim: true,
      uppercase: true,
    },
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
    deliveryAgentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryAgent',
      default: null,
    },
    vehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      default: null,
    },
    shipmentIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Shipment' }],
      default: [],
    },
    routeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryRoute',
      default: null,
    },
    status: {
      type: String,
      enum: TRIP_STATUSES,
      default: 'Draft',
      required: true,
    },
    totalWeightKg: {
      type: Number,
      default: 0,
      min: 0,
    },
    plannedStartAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    events: {
      type: [tripEventSchema],
      default: [],
    },
    assignmentHistory: {
      type: [tripAssignmentHistorySchema],
      default: [],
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
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

deliveryTripSchema.index({ companyId: 1, tripReference: 1 }, { unique: true });
deliveryTripSchema.index({ companyId: 1, status: 1, createdAt: -1 });
deliveryTripSchema.index({ companyId: 1, branchId: 1, status: 1 });
deliveryTripSchema.index({ companyId: 1, deliveryAgentId: 1, status: 1 });
deliveryTripSchema.index({ companyId: 1, vehicleId: 1, status: 1 });

export const DeliveryTrip =
  mongoose.models.DeliveryTrip || mongoose.model('DeliveryTrip', deliveryTripSchema);
