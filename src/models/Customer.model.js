import mongoose from 'mongoose';
import { addressSchema } from './schemas/address.schema.js';

export const CUSTOMER_TYPES = ['individual', 'business'];
export const CUSTOMER_STATUSES = ['active', 'inactive', 'blocked'];

const customerSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    customerCode: {
      type: String,
      required: [true, 'Customer code is required'],
      trim: true,
      uppercase: true,
    },
    customerType: {
      type: String,
      enum: CUSTOMER_TYPES,
      required: [true, 'Customer type is required'],
      default: 'individual',
    },
    name: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
      minlength: [2, 'Customer name must be at least 2 characters'],
      maxlength: [120, 'Customer name cannot exceed 120 characters'],
    },
    businessName: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    phone: {
      type: String,
      required: [true, 'Customer phone is required'],
      trim: true,
    },
    alternativePhone: {
      type: String,
      trim: true,
      default: '',
    },
    defaultAddress: {
      type: addressSchema,
      default: () => ({}),
    },
    savedAddresses: {
      type: [addressSchema],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [1000, 'Notes cannot exceed 1000 characters'],
      default: '',
    },
    status: {
      type: String,
      enum: CUSTOMER_STATUSES,
      default: 'active',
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

customerSchema.index({ companyId: 1, customerCode: 1 }, { unique: true });
customerSchema.index({ companyId: 1, phone: 1 });
customerSchema.index({ companyId: 1, customerType: 1, status: 1 });
customerSchema.index({ companyId: 1, userId: 1 });

export const Customer = mongoose.models.Customer || mongoose.model('Customer', customerSchema);
