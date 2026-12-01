import mongoose from 'mongoose';
import { addressSchema, geoPointSchema } from './schemas/address.schema.js';

export const WAREHOUSE_STATUSES = ['active', 'maintenance', 'inactive'];

const warehouseSchema = new mongoose.Schema(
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
    name: {
      type: String,
      required: [true, 'Warehouse name is required'],
      trim: true,
      minlength: [2, 'Warehouse name must be at least 2 characters'],
      maxlength: [120, 'Warehouse name cannot exceed 120 characters'],
    },
    code: {
      type: String,
      required: [true, 'Warehouse code is required'],
      trim: true,
      uppercase: true,
      minlength: [2, 'Warehouse code must be at least 2 characters'],
      maxlength: [20, 'Warehouse code cannot exceed 20 characters'],
    },
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    phone: {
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
    address: {
      type: addressSchema,
      default: () => ({}),
    },
    location: {
      type: geoPointSchema,
      default: undefined,
    },
    totalCapacityUnits: {
      type: Number,
      required: [true, 'Total capacity is required'],
      min: [1, 'Total capacity must be at least 1 unit'],
    },
    usedCapacityUnits: {
      type: Number,
      default: 0,
      min: [0, 'Used capacity cannot be negative'],
    },
    status: {
      type: String,
      enum: WAREHOUSE_STATUSES,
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

warehouseSchema.index({ companyId: 1, code: 1 }, { unique: true });
warehouseSchema.index({ companyId: 1, status: 1 });
warehouseSchema.index({ companyId: 1, branchId: 1 });

export const Warehouse = mongoose.models.Warehouse || mongoose.model('Warehouse', warehouseSchema);
