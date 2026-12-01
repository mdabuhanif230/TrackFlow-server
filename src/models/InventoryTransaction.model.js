import mongoose from 'mongoose';

export const INVENTORY_TRANSACTION_TYPES = Object.freeze([
  'Stock In',
  'Stock Out',
  'Stock Adjustment',
  'Stock Transfer',
  'Shipment Reservation',
  'Shipment Release',
]);

export const INVENTORY_TRANSACTION_DIRECTIONS = Object.freeze(['in', 'out', 'neutral']);

const inventoryTransactionSchema = new mongoose.Schema(
  {
    reference: {
      type: String,
      required: [true, 'Transaction reference is required'],
      trim: true,
      uppercase: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
    },
    warehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Warehouse',
      required: [true, 'Warehouse ID is required'],
    },
    relatedWarehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Warehouse',
      default: null,
    },
    inventoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Inventory',
      required: [true, 'Inventory item ID is required'],
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    itemName: {
      type: String,
      required: true,
      trim: true,
    },
    transactionType: {
      type: String,
      enum: INVENTORY_TRANSACTION_TYPES,
      required: [true, 'Transaction type is required'],
    },
    direction: {
      type: String,
      enum: INVENTORY_TRANSACTION_DIRECTIONS,
      required: true,
    },
    quantity: {
      type: Number,
      required: [true, 'Quantity is required'],
      min: [1, 'Transaction quantity must be at least 1'],
    },
    previousQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    newQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    previousReservedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    newReservedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    previousDamagedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    newDamagedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    shipmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shipment',
      default: null,
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Performed by user ID is required'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes cannot exceed 500 characters'],
      default: '',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

function blockImmutableMutation() {
  throw new Error('Inventory transactions are immutable and cannot be modified or deleted');
}

inventoryTransactionSchema.pre('findOneAndUpdate', blockImmutableMutation);
inventoryTransactionSchema.pre('updateOne', blockImmutableMutation);
inventoryTransactionSchema.pre('updateMany', blockImmutableMutation);
inventoryTransactionSchema.pre('deleteOne', blockImmutableMutation);
inventoryTransactionSchema.pre('deleteMany', blockImmutableMutation);
inventoryTransactionSchema.pre('findOneAndDelete', blockImmutableMutation);

inventoryTransactionSchema.index({ companyId: 1, reference: 1 }, { unique: true });
inventoryTransactionSchema.index({ companyId: 1, warehouseId: 1, createdAt: -1 });
inventoryTransactionSchema.index({ companyId: 1, inventoryId: 1, createdAt: -1 });
inventoryTransactionSchema.index({ companyId: 1, transactionType: 1, createdAt: -1 });
inventoryTransactionSchema.index({ companyId: 1, shipmentId: 1 });

export const InventoryTransaction =
  mongoose.models.InventoryTransaction ||
  mongoose.model('InventoryTransaction', inventoryTransactionSchema);
