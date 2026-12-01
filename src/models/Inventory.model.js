import mongoose from 'mongoose';

export const INVENTORY_STATUSES = ['active', 'inactive', 'archived'];

export const INVENTORY_UNITS = ['pcs', 'kg', 'g', 'box', 'carton', 'pallet', 'litre', 'roll', 'set'];

const inventorySchema = new mongoose.Schema(
  {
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
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    sku: {
      type: String,
      required: [true, 'SKU is required'],
      trim: true,
      uppercase: true,
      minlength: [2, 'SKU must be at least 2 characters'],
      maxlength: [60, 'SKU cannot exceed 60 characters'],
    },
    name: {
      type: String,
      required: [true, 'Item name is required'],
      trim: true,
      minlength: [2, 'Item name must be at least 2 characters'],
      maxlength: [150, 'Item name cannot exceed 150 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
      default: '',
    },
    category: {
      type: String,
      trim: true,
      maxlength: [80, 'Category cannot exceed 80 characters'],
      default: 'General',
    },
    quantityOnHand: {
      type: Number,
      default: 0,
      min: [0, 'Quantity on hand cannot be negative'],
    },
    reservedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'Reserved quantity cannot be negative'],
    },
    damagedQuantity: {
      type: Number,
      default: 0,
      min: [0, 'Damaged quantity cannot be negative'],
    },
    minStockLevel: {
      type: Number,
      default: 10,
      min: [0, 'Minimum stock level cannot be negative'],
    },
    unit: {
      type: String,
      enum: INVENTORY_UNITS,
      default: 'pcs',
    },
    unitWeightKg: {
      type: Number,
      default: 0,
      min: [0, 'Unit weight cannot be negative'],
    },
    binLocation: {
      type: String,
      trim: true,
      maxlength: [40, 'Bin location cannot exceed 40 characters'],
      default: '',
    },
    status: {
      type: String,
      enum: INVENTORY_STATUSES,
      default: 'active',
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
    toObject: { virtuals: true },
  }
);

/**
 * Available stock = on-hand minus reserved minus damaged.
 * Never stored (avoids drift); computed on read and guarded by atomic
 * conditional updates on every write path.
 */
inventorySchema.virtual('availableQuantity').get(function availableQuantity() {
  const onHand = Number(this.quantityOnHand || 0);
  const reserved = Number(this.reservedQuantity || 0);
  const damaged = Number(this.damagedQuantity || 0);
  return Math.max(0, onHand - reserved - damaged);
});

inventorySchema.virtual('isLowStock').get(function isLowStock() {
  return this.availableQuantity <= Number(this.minStockLevel || 0);
});

inventorySchema.index({ companyId: 1, warehouseId: 1, sku: 1 }, { unique: true });
inventorySchema.index({ companyId: 1, status: 1 });
inventorySchema.index({ companyId: 1, category: 1 });
inventorySchema.index({ companyId: 1, warehouseId: 1 });

export const Inventory = mongoose.models.Inventory || mongoose.model('Inventory', inventorySchema);
