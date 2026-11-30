import mongoose from 'mongoose';

const addressSchema = new mongoose.Schema(
  {
    street: { type: String, trim: true, default: '' },
    area: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    district: { type: String, trim: true, default: '' },
    division: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: 'Bangladesh' },
  },
  { _id: false }
);

const companySettingsSchema = new mongoose.Schema(
  {
    allowLiveTrackingMap: { type: Boolean, default: true },
    defaultBaseFee: { type: Number, min: 0, default: 60 },
    defaultPerKgFee: { type: Number, min: 0, default: 20 },
    codFeePercent: { type: Number, min: 0, max: 100, default: 1 },
  },
  { _id: false }
);

const companySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Company name is required'],
      trim: true,
      minlength: [2, 'Company name must be at least 2 characters'],
      maxlength: [120, 'Company name cannot exceed 120 characters'],
    },
    slug: {
      type: String,
      required: [true, 'Company slug is required'],
      trim: true,
      lowercase: true,
      match: [/^[a-z0-9-]+$/, 'Slug may contain only lowercase letters, numbers, and hyphens'],
    },
    code: {
      type: String,
      trim: true,
      uppercase: true,
      minlength: [3, 'Company code must be at least 3 characters'],
      maxlength: [8, 'Company code cannot exceed 8 characters'],
    },
    email: {
      type: String,
      required: [true, 'Company email is required'],
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      required: [true, 'Company phone is required'],
      trim: true,
    },
    logo: {
      type: String,
      trim: true,
      default: null,
    },
    address: {
      type: addressSchema,
      default: () => ({}),
    },
    country: {
      type: String,
      trim: true,
      default: 'Bangladesh',
    },
    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'BDT',
    },
    timezone: {
      type: String,
      trim: true,
      default: 'Asia/Dhaka',
    },
    settings: {
      type: companySettingsSchema,
      default: () => ({}),
    },
    subscriptionStatus: {
      type: String,
      enum: ['trial', 'active', 'past_due', 'suspended'],
      default: 'trial',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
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

companySchema.index({ slug: 1 }, { unique: true });
companySchema.index({ code: 1 }, { unique: true, sparse: true });
companySchema.index({ subscriptionStatus: 1, isActive: 1 });

export const Company = mongoose.models.Company || mongoose.model('Company', companySchema);
