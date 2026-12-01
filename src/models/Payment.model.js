import mongoose from 'mongoose';

export const PAYMENT_METHODS = Object.freeze([
  'Cash',
  'Cash on Delivery',
  'Bank Transfer',
  'Mobile Financial Service',
  'Online Payment',
]);

export const PAYMENT_STATUSES_P6 = Object.freeze([
  'Pending',
  'Processing',
  'Completed',
  'Failed',
  'Refunded',
  'Cancelled',
]);

export const COD_STATUSES = Object.freeze([
  'Pending Collection',
  'Collected',
  'Submitted',
  'Reconciled',
  'Disputed',
]);

export const PAYMENT_PROVIDERS = Object.freeze([
  'internal',
  'sandbox',
  'sslcommerz',
  'bkash',
  'nagad',
  'stripe',
]);

const paymentHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    previousStatus: { type: String, default: '' },
    newStatus: { type: String, default: '' },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    notes: { type: String, trim: true, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    paymentReference: {
      type: String,
      required: [true, 'Payment reference is required'],
      trim: true,
      uppercase: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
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
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
    },
    amount: {
      type: Number,
      required: [true, 'Amount is required'],
      min: [0, 'Amount cannot be negative'],
    },
    refundedAmount: {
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
    paymentMethod: {
      type: String,
      enum: PAYMENT_METHODS,
      required: [true, 'Payment method is required'],
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES_P6,
      default: 'Pending',
      required: true,
    },
    transactionReference: {
      type: String,
      trim: true,
      default: '',
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: undefined,
    },
    provider: {
      type: String,
      enum: PAYMENT_PROVIDERS,
      default: 'internal',
    },
    providerResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    cod: {
      isCod: { type: Boolean, default: false },
      codStatus: {
        type: String,
        enum: COD_STATUSES,
        default: 'Pending Collection',
      },
      collectedByAgentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'DeliveryAgent',
        default: null,
      },
      collectedAt: { type: Date, default: null },
      collectionReference: { type: String, trim: true, default: '' },
      submittedAt: { type: Date, default: null },
      receivedByUserId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      reconciledByUserId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      reconciledAt: { type: Date, default: null },
      settledInSettlementId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Settlement',
        default: null,
      },
      disputeReason: { type: String, trim: true, default: '' },
    },
    isFinalized: {
      type: Boolean,
      default: false,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    history: {
      type: [paymentHistorySchema],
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

paymentSchema.index({ companyId: 1, paymentReference: 1 }, { unique: true });
paymentSchema.index(
  { companyId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
paymentSchema.index({ companyId: 1, paymentStatus: 1, createdAt: -1 });
paymentSchema.index({ companyId: 1, paymentMethod: 1, createdAt: -1 });
paymentSchema.index({ companyId: 1, customerId: 1, createdAt: -1 });
paymentSchema.index({ companyId: 1, shipmentId: 1 });
paymentSchema.index({ companyId: 1, 'cod.isCod': 1, 'cod.codStatus': 1 });

export const Payment = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
