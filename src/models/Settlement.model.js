import mongoose from 'mongoose';

export const SETTLEMENT_STATUSES = Object.freeze([
  'Draft',
  'Pending Review',
  'Approved',
  'Paid',
  'Cancelled',
]);

const settlementAdjustmentSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true, maxlength: 200 },
    amount: { type: Number, required: true },
    recordedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const settlementSchema = new mongoose.Schema(
  {
    settlementReference: {
      type: String,
      required: [true, 'Settlement reference is required'],
      trim: true,
      uppercase: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: [true, 'Merchant/Customer ID is required'],
    },
    currency: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      default: 'BDT',
    },
    paymentIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Payment' }],
      required: true,
      validate: [(val) => Array.isArray(val) && val.length > 0, 'At least one COD payment is required'],
    },
    collectedCodAmount: { type: Number, required: true, min: 0 },
    deliveryCharges: { type: Number, default: 0, min: 0 },
    otherFees: { type: Number, default: 0, min: 0 },
    previousAdjustments: { type: Number, default: 0 },
    netPayableAmount: { type: Number, required: true },
    adjustments: {
      type: [settlementAdjustmentSchema],
      default: [],
    },
    status: {
      type: String,
      enum: SETTLEMENT_STATUSES,
      default: 'Pending Review',
      required: true,
    },
    isFinalized: {
      type: Boolean,
      default: false,
    },
    reviewedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    approvedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    paidByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    paidAt: { type: Date, default: null },
    payoutReference: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    createdByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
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

settlementSchema.index({ companyId: 1, settlementReference: 1 }, { unique: true });
settlementSchema.index({ companyId: 1, customerId: 1, createdAt: -1 });
settlementSchema.index({ companyId: 1, status: 1, createdAt: -1 });

export const Settlement =
  mongoose.models.Settlement || mongoose.model('Settlement', settlementSchema);
