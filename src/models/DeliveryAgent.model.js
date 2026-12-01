import mongoose from 'mongoose';

export const AGENT_AVAILABILITY_STATUSES = [
  'available',
  'assigned',
  'on_delivery',
  'off_duty',
  'suspended',
];

const deliveryAgentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User account is required'],
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: [true, 'Branch assignment is required'],
    },
    vehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      default: null,
    },
    employeeCode: {
      type: String,
      required: [true, 'Employee code is required'],
      trim: true,
      uppercase: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    licenseNumber: {
      type: String,
      trim: true,
      default: '',
    },
    availabilityStatus: {
      type: String,
      enum: AGENT_AVAILABILITY_STATUSES,
      default: 'available',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    locationSharingEnabled: {
      type: Boolean,
      default: false,
    },
    currentLocation: {
      type: new mongoose.Schema(
        {
          type: {
            type: String,
            enum: ['Point'],
            default: 'Point',
          },
          coordinates: {
            type: [Number],
            required: true,
          },
          updatedAt: { type: Date, default: null },
          isSimulated: { type: Boolean, default: false },
        },
        { _id: false }
      ),
      default: undefined,
    },
    metrics: {
      totalDeliveries: { type: Number, default: 0, min: 0 },
      successfulDeliveries: { type: Number, default: 0, min: 0 },
      failedDeliveries: { type: Number, default: 0, min: 0 },
      codCashInHand: { type: Number, default: 0, min: 0 },
    },
    assignmentHistory: {
      type: [
        new mongoose.Schema(
          {
            vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle', default: null },
            branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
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

deliveryAgentSchema.index({ companyId: 1, userId: 1 }, { unique: true });
deliveryAgentSchema.index({ companyId: 1, employeeCode: 1 }, { unique: true });
deliveryAgentSchema.index({ companyId: 1, branchId: 1, availabilityStatus: 1 });
deliveryAgentSchema.index({ currentLocation: '2dsphere' }, { sparse: true });

export const DeliveryAgent =
  mongoose.models.DeliveryAgent || mongoose.model('DeliveryAgent', deliveryAgentSchema);
