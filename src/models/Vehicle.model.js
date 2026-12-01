import mongoose from 'mongoose';

export const VEHICLE_TYPES = ['motorcycle', 'van', 'pickup', 'truck', 'bicycle'];
export const VEHICLE_STATUSES = ['available', 'assigned', 'on_trip', 'maintenance', 'inactive'];

const maintenanceRecordSchema = new mongoose.Schema(
  {
    date: { type: Date, required: true, default: Date.now },
    description: { type: String, required: true, trim: true, maxlength: 300 },
    cost: { type: Number, min: 0, default: 0 },
    performedBy: { type: String, trim: true, default: '' },
    nextDueDate: { type: Date, default: null },
  },
  { _id: false }
);

const vehicleSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
    },
    registrationNumber: {
      type: String,
      required: [true, 'Registration number is required'],
      trim: true,
      uppercase: true,
    },
    type: {
      type: String,
      enum: VEHICLE_TYPES,
      required: [true, 'Vehicle type is required'],
    },
    makeModel: {
      type: String,
      trim: true,
      default: '',
    },
    capacityKg: {
      type: Number,
      required: [true, 'Capacity (kg) is required'],
      min: [1, 'Capacity must be at least 1 kg'],
    },
    assignedDriverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryAgent',
      default: null,
    },
    status: {
      type: String,
      enum: VEHICLE_STATUSES,
      default: 'available',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    maintenanceRecords: {
      type: [maintenanceRecordSchema],
      default: [],
    },
    assignmentHistory: {
      type: [
        new mongoose.Schema(
          {
            driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryAgent', default: null },
            tripId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryTrip', default: null },
            assignedAt: { type: Date, default: Date.now },
            unassignedAt: { type: Date, default: null },
            assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
            notes: { type: String, trim: true, default: '' },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    statusHistory: {
      type: [
        new mongoose.Schema(
          {
            previousStatus: { type: String, default: '' },
            status: { type: String, required: true },
            changedAt: { type: Date, default: Date.now },
            changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
            reason: { type: String, trim: true, default: '' },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    insuranceExpiry: {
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

vehicleSchema.index({ companyId: 1, registrationNumber: 1 }, { unique: true });
vehicleSchema.index({ companyId: 1, status: 1 });
vehicleSchema.index({ companyId: 1, branchId: 1 });

export const Vehicle = mongoose.models.Vehicle || mongoose.model('Vehicle', vehicleSchema);
