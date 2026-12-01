import mongoose from 'mongoose';

const planLimitsSchema = new mongoose.Schema(
  {
    maxUsers: { type: Number, default: 10 },
    maxBranches: { type: Number, default: 3 },
    maxWarehouses: { type: Number, default: 3 },
    maxMonthlyShipments: { type: Number, default: 250 },
    maxDeliveryAgents: { type: Number, default: 10 },
    maxVehicles: { type: Number, default: 10 },
  },
  { _id: false }
);

const planFeaturesSchema = new mongoose.Schema(
  {
    inventoryManagement: { type: Boolean, default: true },
    fleetManagement: { type: Boolean, default: true },
    financialReports: { type: Boolean, default: false },
    advancedAnalytics: { type: Boolean, default: false },
    customConfig: { type: Boolean, default: false },
    prioritySupport: { type: Boolean, default: false },
  },
  { _id: false }
);

const subscriptionPlanSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, 'Plan code is required'],
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 30,
    },
    name: {
      type: String,
      required: [true, 'Plan name is required'],
      trim: true,
      maxlength: 80,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'BDT',
    },
    monthlyPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    yearlyPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    trialDays: {
      type: Number,
      default: 14,
      min: 0,
    },
    gracePeriodDays: {
      type: Number,
      default: 7,
      min: 0,
    },
    limits: {
      type: planLimitsSchema,
      default: () => ({}),
    },
    features: {
      type: planFeaturesSchema,
      default: () => ({}),
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    isConfigurablePlaceholder: {
      type: Boolean,
      default: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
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

subscriptionPlanSchema.index({ code: 1 }, { unique: true });
subscriptionPlanSchema.index({ isActive: 1, sortOrder: 1 });

export const SubscriptionPlan =
  mongoose.models.SubscriptionPlan ||
  mongoose.model('SubscriptionPlan', subscriptionPlanSchema);
