import mongoose from 'mongoose';

export const REFUND_DISPUTE_TYPES = Object.freeze(['refund', 'dispute']);

export const REFUND_DISPUTE_STATUSES = Object.freeze([
  'Pending',
  'Under Review',
  'Approved',
  'Rejected',
  'Resolved',
]);

export const PROVIDER_REFUND_STATUSES = Object.freeze([
  'not_applicable',
  'pending_external',
  'sandbox_only',
  'confirmed',
]);

const refundDisputeSchema = new mongoose.Schema(
  {
    reference: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      required: true,
    },
    shipmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shipment',
      default: null,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    recordType: {
      type: String,
      enum: REFUND_DISPUTE_TYPES,
      required: true,
    },
    amount: {
      type: Number,
      default: 0,
      min: 0,
    },
    currency: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      default: 'BDT',
    },
    reason: {
      type: String,
      required: [true, 'Reason is required'],
      trim: true,
      maxlength: 300,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    status: {
      type: String,
      enum: REFUND_DISPUTE_STATUSES,
      default: 'Pending',
      required: true,
    },
    providerRefundStatus: {
      type: String,
      enum: PROVIDER_REFUND_STATUSES,
      default: 'not_applicable',
    },
    requestedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reviewedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: { type: Date, default: null },
    resolutionNotes: { type: String, trim: true, maxlength: 500, default: '' },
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

refundDisputeSchema.index({ companyId: 1, reference: 1 }, { unique: true });
refundDisputeSchema.index({ companyId: 1, paymentId: 1, createdAt: -1 });
refundDisputeSchema.index({ companyId: 1, recordType: 1, status: 1 });

export const RefundDispute =
  mongoose.models.RefundDispute || mongoose.model('RefundDispute', refundDisputeSchema);
