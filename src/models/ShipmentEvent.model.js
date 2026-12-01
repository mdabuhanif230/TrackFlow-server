import mongoose from 'mongoose';
import { SHIPMENT_STATUSES } from '../constants/shipmentStatuses.js';

const shipmentEventSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    shipmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shipment',
      required: [true, 'Shipment ID is required'],
    },
    trackingNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    previousStatus: {
      type: String,
      enum: [...SHIPMENT_STATUSES, null],
      default: null,
    },
    status: {
      type: String,
      enum: SHIPMENT_STATUSES,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    locationLabel: {
      type: String,
      trim: true,
      default: '',
    },
    coordinates: {
      type: [Number],
      default: undefined,
    },
    source: {
      type: String,
      trim: true,
      default: 'system',
    },
    isSimulatedLocation: {
      type: Boolean,
      default: false,
    },
    isPublicVisible: {
      type: Boolean,
      default: true,
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    warehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Warehouse',
      default: null,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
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

shipmentEventSchema.index({ shipmentId: 1, createdAt: -1 });
shipmentEventSchema.index({ companyId: 1, trackingNumber: 1, createdAt: -1 });

export const ShipmentEvent =
  mongoose.models.ShipmentEvent || mongoose.model('ShipmentEvent', shipmentEventSchema);
