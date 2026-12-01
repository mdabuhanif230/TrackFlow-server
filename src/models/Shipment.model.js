import mongoose from 'mongoose';
import { addressSchema } from './schemas/address.schema.js';
import { SHIPMENT_STATUSES } from '../constants/shipmentStatuses.js';

export const SERVICE_TYPES = ['standard', 'express', 'same_day'];
export const PAYMENT_MODES = ['prepaid', 'cod', 'credit'];
export const PAYMENT_STATUSES = [
  'pending',
  'collected',
  'reconciled',
  'settled',
  'refunded',
  'failed',
];

const partySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: '' },
    address: { type: addressSchema, default: () => ({}) },
  },
  { _id: false }
);

const parcelSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true, maxlength: 300 },
    category: { type: String, trim: true, default: 'General' },
    weightKg: { type: Number, required: true, min: [0.1, 'Weight must be at least 0.1 kg'] },
    dimensionsCm: {
      l: { type: Number, min: 0, default: 0 },
      w: { type: Number, min: 0, default: 0 },
      h: { type: Number, min: 0, default: 0 },
    },
    declaredValue: { type: Number, min: 0, default: 0 },
    quantity: { type: Number, min: 1, default: 1 },
    fragile: { type: Boolean, default: false },
  },
  { _id: false }
);

const pricingSchema = new mongoose.Schema(
  {
    currency: { type: String, trim: true, uppercase: true, default: 'BDT' },
    deliveryFee: { type: Number, min: 0, default: 0 },
    codAmount: { type: Number, min: 0, default: 0 },
    codFee: { type: Number, min: 0, default: 0 },
    discount: { type: Number, min: 0, default: 0 },
    totalPayable: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const shipmentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    trackingNumber: {
      type: String,
      required: [true, 'Tracking number is required'],
      trim: true,
      uppercase: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: [true, 'Customer ID is required'],
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator user ID is required'],
    },
    originBranchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
    },
    destinationBranchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
    },
    currentWarehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Warehouse',
      default: null,
    },
    assignedAgentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryAgent',
      default: null,
    },
    assignedVehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      default: null,
    },
    sender: {
      type: partySchema,
      required: true,
    },
    recipient: {
      type: partySchema,
      required: true,
    },
    parcel: {
      type: parcelSchema,
      required: true,
    },
    serviceType: {
      type: String,
      enum: SERVICE_TYPES,
      default: 'standard',
    },
    status: {
      type: String,
      enum: SHIPMENT_STATUSES,
      required: true,
      default: 'Pending',
    },
    pricing: {
      type: pricingSchema,
      default: () => ({}),
    },
    paymentMode: {
      type: String,
      enum: PAYMENT_MODES,
      default: 'cod',
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'pending',
    },
    estimatedDeliveryAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      trim: true,
      default: '',
    },
    lastKnownLocation: {
      label: { type: String, trim: true, default: '' },
      coordinates: { type: [Number], default: undefined },
      isSimulated: { type: Boolean, default: false },
      updatedAt: { type: Date, default: null },
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [1000, 'Notes cannot exceed 1000 characters'],
      default: '',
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

shipmentSchema.index({ trackingNumber: 1 }, { unique: true });
shipmentSchema.index({ companyId: 1, status: 1, createdAt: -1 });
shipmentSchema.index({ companyId: 1, customerId: 1, createdAt: -1 });
shipmentSchema.index({ companyId: 1, assignedAgentId: 1, status: 1 });
shipmentSchema.index({ companyId: 1, currentWarehouseId: 1, status: 1 });

export const Shipment = mongoose.models.Shipment || mongoose.model('Shipment', shipmentSchema);
