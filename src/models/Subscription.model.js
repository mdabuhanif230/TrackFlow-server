import mongoose from 'mongoose';

export const SUBSCRIPTION_STATUSES = Object.freeze([
  'Trial',
  'Active',
  'Past Due',
  'Suspended',
  'Cancelled',
  'Expired',
]);

export const BILLING_CYCLES = Object.freeze(['monthly', 'yearly']);

const subscriptionHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    previousPlanCode: { type: String, default: '' },
    newPlanCode: { type: String, default: '' },
    previousStatus: { type: String, default: '' },
    newStatus: { type: String, default: '' },
    billingCycle: { type: String, default: '' },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, trim: true, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const subscriptionBillingRecordSchema = new mongoose.Schema(
  {
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'BDT' },
    billingCycle: { type: String, enum: BILLING_CYCLES, default: 'monthly' },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    status: { type: String, default: 'Issued' },
    billingMode: { type: String, default: 'sandbox_billing' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const subscriptionSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionPlan',
      required: [true, 'Plan ID is required'],
    },
    planCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    status: {
      type: String,
      enum: SUBSCRIPTION_STATUSES,
      default: 'Trial',
      required: true,
    },
    billingCycle: {
      type: String,
      enum: BILLING_CYCLES,
      default: 'monthly',
    },
    startDate: { type: Date, default: Date.now },
    endDate: { type: Date, required: true },
    renewalDate: { type: Date, default: null },
    trialEndsAt: { type: Date, default: null },
    graceEndsAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, default: '' },
    customLimitOverrides: {
      maxUsers: { type: Number, default: null },
      maxBranches: { type: Number, default: null },
      maxWarehouses: { type: Number, default: null },
      maxMonthlyShipments: { type: Number, default: null },
      maxDeliveryAgents: { type: Number, default: null },
      maxVehicles: { type: Number, default: null },
    },
    history: {
      type: [subscriptionHistorySchema],
      default: [],
    },
    billingRecords: {
      type: [subscriptionBillingRecordSchema],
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

subscriptionSchema.index({ companyId: 1 }, { unique: true });
subscriptionSchema.index({ status: 1, endDate: 1 });
subscriptionSchema.index({ planId: 1, status: 1 });

export const Subscription =
  mongoose.models.Subscription || mongoose.model('Subscription', subscriptionSchema);
