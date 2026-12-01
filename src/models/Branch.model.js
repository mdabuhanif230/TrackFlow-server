import mongoose from 'mongoose';
import { addressSchema, geoPointSchema } from './schemas/address.schema.js';

export const BRANCH_TYPES = ['hq', 'hub', 'regional_branch', 'pickup_point'];

const branchSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    name: {
      type: String,
      required: [true, 'Branch name is required'],
      trim: true,
      minlength: [2, 'Branch name must be at least 2 characters'],
      maxlength: [120, 'Branch name cannot exceed 120 characters'],
    },
    code: {
      type: String,
      required: [true, 'Branch code is required'],
      trim: true,
      uppercase: true,
      minlength: [2, 'Branch code must be at least 2 characters'],
      maxlength: [20, 'Branch code cannot exceed 20 characters'],
    },
    type: {
      type: String,
      enum: BRANCH_TYPES,
      default: 'regional_branch',
    },
    phone: {
      type: String,
      required: [true, 'Branch phone is required'],
      trim: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    assignedUserIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    address: {
      type: addressSchema,
      default: () => ({}),
    },
    location: {
      type: geoPointSchema,
      default: undefined,
    },
    isActive: {
      type: Boolean,
      default: true,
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

branchSchema.index({ companyId: 1, code: 1 }, { unique: true });
branchSchema.index({ companyId: 1, isActive: 1 });
branchSchema.index({ location: '2dsphere' }, { sparse: true });

export const Branch = mongoose.models.Branch || mongoose.model('Branch', branchSchema);
