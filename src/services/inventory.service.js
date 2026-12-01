import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Inventory } from '../models/Inventory.model.js';
import { InventoryTransaction } from '../models/InventoryTransaction.model.js';
import { Warehouse } from '../models/Warehouse.model.js';
import { Customer } from '../models/Customer.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  assertWarehouseAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { recordActivity } from './activityLog.service.js';
import { emitToCompany } from './realtime.service.js';
import { notifyCompanyRoles } from './notification.service.js';

function generateTxnReference(prefix = 'INV') {
  const now = new Date();
  const yymmdd = [
    String(now.getUTCFullYear()).slice(-2),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    String(now.getUTCDate()).padStart(2, '0'),
  ].join('');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${yymmdd}-${rand}`;
}

async function assertAuthorizedWarehouse(warehouseId, req) {
  const warehouse = await Warehouse.findById(warehouseId);
  if (!warehouse) {
    throw new AppError('Warehouse not found', 404, [], 'INVALID_WAREHOUSE');
  }
  assertTenantAccess(warehouse.companyId, req);
  assertWarehouseAccess(warehouse._id, req);
  if (req.user.role === ROLES.BRANCH_MANAGER && warehouse.branchId) {
    assertBranchAccess(warehouse.branchId, req);
  }
  return warehouse;
}

async function getAuthorizedWarehouseIds(req) {
  if (req.user.role === ROLES.WAREHOUSE_MANAGER) {
    return (req.user.assignedWarehouseIds || []).map(String);
  }
  if (req.user.role === ROLES.BRANCH_MANAGER) {
    const ids = await Warehouse.find({
      companyId: req.tenantId,
      branchId: { $in: req.user.assignedBranchIds || [] },
    }).distinct('_id');
    return ids.map(String);
  }
  return null;
}

async function emitAndNotifyStockChange({
  companyId,
  item,
  previousAvailable,
  actorUserId,
  notificationType,
  notificationTitle,
  notificationMessage,
  dedupKey,
}) {
  const json = item.toJSON ? item.toJSON() : item;
  emitToCompany(companyId, 'inventory:stock_updated', {
    inventoryId: String(json._id),
    warehouseId: String(json.warehouseId?._id || json.warehouseId),
    sku: json.sku,
    name: json.name,
    quantityOnHand: json.quantityOnHand,
    reservedQuantity: json.reservedQuantity,
    damagedQuantity: json.damagedQuantity,
    availableQuantity: json.availableQuantity,
    minStockLevel: json.minStockLevel,
    isLowStock: json.isLowStock,
    updatedAt: new Date().toISOString(),
  });

  if (notificationType) {
    await notifyCompanyRoles({
      companyId,
      roles: [ROLES.COMPANY_ADMIN, ROLES.WAREHOUSE_MANAGER],
      warehouseId: json.warehouseId?._id || json.warehouseId,
      excludeUserId: actorUserId,
      type: notificationType,
      title: notificationTitle,
      message: notificationMessage,
      severity: 'info',
      resourceType: 'Inventory',
      resourceId: json._id,
      dedupKey,
      metadata: {
        sku: json.sku,
        warehouseId: String(json.warehouseId?._id || json.warehouseId),
        availableQuantity: json.availableQuantity,
      },
    });
  }

  if (json.isLowStock && (previousAvailable === undefined || previousAvailable > json.minStockLevel || json.availableQuantity < previousAvailable)) {
    emitToCompany(companyId, 'inventory:low_stock', {
      inventoryId: String(json._id),
      warehouseId: String(json.warehouseId?._id || json.warehouseId),
      sku: json.sku,
      name: json.name,
      availableQuantity: json.availableQuantity,
      minStockLevel: json.minStockLevel,
      timestamp: new Date().toISOString(),
    });

    await notifyCompanyRoles({
      companyId,
      roles: [ROLES.COMPANY_ADMIN, ROLES.WAREHOUSE_MANAGER],
      warehouseId: json.warehouseId?._id || json.warehouseId,
      type: 'low_stock',
      title: `Low stock alert: ${json.sku}`,
      message: `${json.name} (${json.sku}) has ${json.availableQuantity} ${json.unit} available (min ${json.minStockLevel}).`,
      severity: 'warning',
      resourceType: 'Inventory',
      resourceId: json._id,
      dedupKey: `low_stock:${json._id}:${json.availableQuantity}:${json.minStockLevel}`,
      metadata: {
        sku: json.sku,
        availableQuantity: json.availableQuantity,
        minStockLevel: json.minStockLevel,
      },
    });
  }
}

export async function listInventory(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'name', 'sku', 'quantityOnHand', 'minStockLevel'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);
  const authorizedWarehouseIds = await getAuthorizedWarehouseIds(req);

  if (authorizedWarehouseIds !== null) {
    if (query.warehouseId && !authorizedWarehouseIds.includes(String(query.warehouseId))) {
      throw new AppError('Access denied for this warehouse', 403, [], 'WAREHOUSE_SCOPE_DENIED');
    }
    filter.warehouseId = query.warehouseId || { $in: authorizedWarehouseIds };
  } else if (query.warehouseId) {
    filter.warehouseId = query.warehouseId;
  }

  if (query.category) filter.category = query.category;
  if (query.status) filter.status = query.status;

  if (query.lowStock === 'true') {
    filter.$expr = {
      $lte: [
        { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] },
        '$minStockLevel',
      ],
    };
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [{ name: searchRegex }, { sku: searchRegex }, { description: searchRegex }];
  }

  const summaryMatch = { ...filter };
  if (summaryMatch.companyId && typeof summaryMatch.companyId === 'string') {
    summaryMatch.companyId = new mongoose.Types.ObjectId(summaryMatch.companyId);
  }
  if (summaryMatch.warehouseId && typeof summaryMatch.warehouseId === 'string') {
    summaryMatch.warehouseId = new mongoose.Types.ObjectId(summaryMatch.warehouseId);
  } else if (summaryMatch.warehouseId?.$in) {
    summaryMatch.warehouseId = {
      $in: summaryMatch.warehouseId.$in.map((id) => new mongoose.Types.ObjectId(String(id))),
    };
  }

  const [items, total, summaryAgg, categories] = await Promise.all([
    Inventory.find(filter)
      .populate('warehouseId', 'name code address.city')
      .populate('customerId', 'name customerCode')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Inventory.countDocuments(filter),
    Inventory.aggregate([
      { $match: summaryMatch },
      {
        $project: {
          quantityOnHand: 1,
          reservedQuantity: 1,
          damagedQuantity: 1,
          minStockLevel: 1,
          availableQuantity: {
            $max: [
              0,
              { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] },
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          totalSkus: { $sum: 1 },
          totalUnitsOnHand: { $sum: '$quantityOnHand' },
          totalReserved: { $sum: '$reservedQuantity' },
          totalDamaged: { $sum: '$damagedQuantity' },
          totalAvailable: { $sum: '$availableQuantity' },
          lowStockCount: {
            $sum: { $cond: [{ $lte: ['$availableQuantity', '$minStockLevel'] }, 1, 0] },
          },
        },
      },
    ]),
    Inventory.distinct('category', buildTenantFilter(req)),
  ]);

  const summary = summaryAgg[0] || {
    totalSkus: 0,
    totalUnitsOnHand: 0,
    totalReserved: 0,
    totalDamaged: 0,
    totalAvailable: 0,
    lowStockCount: 0,
  };
  delete summary._id;

  return {
    items: items.map((i) => i.toJSON()),
    summary,
    categories: categories.filter(Boolean).sort(),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getInventoryById(inventoryId, req) {
  const item = await Inventory.findById(inventoryId)
    .populate('warehouseId', 'name code address.city branchId')
    .populate('customerId', 'name customerCode');

  if (!item) {
    throw new AppError('Inventory item not found', 404, [], 'NOT_FOUND');
  }

  await assertAuthorizedWarehouse(item.warehouseId?._id || item.warehouseId, req);

  const recentTransactions = await InventoryTransaction.find({
    companyId: item.companyId,
    inventoryId: item._id,
  })
    .populate('warehouseId', 'name code')
    .populate('relatedWarehouseId', 'name code')
    .populate('shipmentId', 'trackingNumber status')
    .populate('performedBy', 'name role')
    .sort({ createdAt: -1 })
    .limit(20);

  return {
    item: item.toJSON(),
    transactions: recentTransactions.map((t) => t.toJSON()),
  };
}

export async function createInventoryItem(payload, req) {
  const warehouse = await assertAuthorizedWarehouse(payload.warehouseId, req);
  const companyId = warehouse.companyId;

  if (payload.customerId) {
    const customer = await Customer.findOne({ _id: payload.customerId, companyId });
    if (!customer) {
      throw new AppError('Customer not found in this company', 404, [], 'INVALID_CUSTOMER');
    }
  }

  const quantityOnHand = Number(payload.quantityOnHand || 0);
  const damagedQuantity = Number(payload.damagedQuantity || 0);
  if (damagedQuantity > quantityOnHand) {
    throw new AppError(
      'Damaged quantity cannot exceed quantity on hand',
      400,
      [],
      'INVALID_STOCK_QUANTITY'
    );
  }

  const normalizedSku = payload.sku.trim().toUpperCase();
  const existing = await Inventory.findOne({
    companyId,
    warehouseId: warehouse._id,
    sku: normalizedSku,
  });
  if (existing) {
    throw new AppError(
      `SKU '${normalizedSku}' already exists in this warehouse`,
      409,
      [],
      'DUPLICATE_SKU'
    );
  }

  const created = await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    const [item] = await Inventory.create(
      [
        {
          companyId,
          warehouseId: warehouse._id,
          customerId: payload.customerId || null,
          sku: normalizedSku,
          name: payload.name,
          description: payload.description || '',
          category: payload.category || 'General',
          quantityOnHand,
          reservedQuantity: 0,
          damagedQuantity,
          minStockLevel: payload.minStockLevel ?? 10,
          unit: payload.unit || 'pcs',
          unitWeightKg: payload.unitWeightKg ?? 0,
          binLocation: payload.binLocation || '',
          status: payload.status || 'active',
        },
      ],
      opts
    );

    if (quantityOnHand > 0) {
      await InventoryTransaction.create(
        [
          {
            reference: generateTxnReference('IN'),
            companyId,
            warehouseId: warehouse._id,
            inventoryId: item._id,
            sku: item.sku,
            itemName: item.name,
            transactionType: 'Stock In',
            direction: 'in',
            quantity: quantityOnHand,
            previousQuantity: 0,
            newQuantity: quantityOnHand,
            previousReservedQuantity: 0,
            newReservedQuantity: 0,
            previousDamagedQuantity: 0,
            newDamagedQuantity: damagedQuantity,
            performedBy: req.user._id,
            notes: payload.notes || 'Initial inventory opening stock',
          },
        ],
        opts
      );
    }

    await recordActivity(
      {
        companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'inventory.create',
        resourceType: 'Inventory',
        resourceId: item._id,
        req,
        metadata: { sku: item.sku, warehouseId: String(warehouse._id), quantityOnHand },
      },
      session
    );

    return item;
  });

  await emitAndNotifyStockChange({
    companyId,
    item: created,
    previousAvailable: undefined,
    actorUserId: req.user._id,
  });

  return getInventoryById(created._id, req);
}

export async function updateInventoryItem(inventoryId, updates, req) {
  const item = await Inventory.findById(inventoryId);
  if (!item) {
    throw new AppError('Inventory item not found', 404, [], 'NOT_FOUND');
  }

  await assertAuthorizedWarehouse(item.warehouseId, req);

  if (updates.customerId) {
    const customer = await Customer.findOne({ _id: updates.customerId, companyId: item.companyId });
    if (!customer) {
      throw new AppError('Customer not found in this company', 404, [], 'INVALID_CUSTOMER');
    }
  }

  const allowedFields = [
    'customerId',
    'name',
    'description',
    'category',
    'minStockLevel',
    'unit',
    'unitWeightKg',
    'binLocation',
    'status',
  ];
  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      item[field] = updates[field];
    }
  }

  await item.save();

  await recordActivity({
    companyId: item.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'inventory.update',
    resourceType: 'Inventory',
    resourceId: item._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return getInventoryById(item._id, req);
}

export async function adjustInventoryStock(inventoryId, payload, req) {
  const existing = await Inventory.findById(inventoryId);
  if (!existing) {
    throw new AppError('Inventory item not found', 404, [], 'NOT_FOUND');
  }

  await assertAuthorizedWarehouse(existing.warehouseId, req);

  if (existing.status === 'archived') {
    throw new AppError('Cannot adjust stock for an archived item', 409, [], 'ITEM_ARCHIVED');
  }

  const qty = Number(payload.quantity);
  const { adjustmentType, notes = '' } = payload;

  let transactionType;
  let direction;
  let filterGuard = { _id: existing._id, companyId: existing.companyId };
  let updateOp;

  if (adjustmentType === 'stock_in' || adjustmentType === 'adjustment_in') {
    transactionType = adjustmentType === 'stock_in' ? 'Stock In' : 'Stock Adjustment';
    direction = 'in';
    updateOp = { $inc: { quantityOnHand: qty } };
  } else if (adjustmentType === 'stock_out' || adjustmentType === 'adjustment_out') {
    transactionType = adjustmentType === 'stock_out' ? 'Stock Out' : 'Stock Adjustment';
    direction = 'out';
    filterGuard.$expr = {
      $gte: [
        { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] },
        qty,
      ],
    };
    updateOp = { $inc: { quantityOnHand: -qty } };
  } else if (adjustmentType === 'mark_damaged') {
    transactionType = 'Stock Adjustment';
    direction = 'out';
    filterGuard.$expr = {
      $gte: [
        { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] },
        qty,
      ],
    };
    updateOp = { $inc: { damagedQuantity: qty } };
  } else if (adjustmentType === 'recover_damaged') {
    transactionType = 'Stock Adjustment';
    direction = 'in';
    filterGuard.damagedQuantity = { $gte: qty };
    updateOp = { $inc: { damagedQuantity: -qty } };
  } else {
    throw new AppError('Unsupported adjustment type', 400, [], 'INVALID_ADJUSTMENT_TYPE');
  }

  const previousAvailable = existing.availableQuantity;

  const { updatedItem, transaction } = await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    const beforeDoc = await Inventory.findOne(
      { _id: existing._id, companyId: existing.companyId },
      null,
      opts
    );

    const updated = await Inventory.findOneAndUpdate(filterGuard, updateOp, {
      new: true,
      ...opts,
    });

    if (!updated) {
      throw new AppError(
        'Insufficient available or damaged stock for this adjustment',
        409,
        [],
        'INSUFFICIENT_STOCK'
      );
    }

    const [txn] = await InventoryTransaction.create(
      [
        {
          reference: generateTxnReference('ADJ'),
          companyId: existing.companyId,
          warehouseId: existing.warehouseId,
          inventoryId: existing._id,
          sku: existing.sku,
          itemName: existing.name,
          transactionType,
          direction,
          quantity: qty,
          previousQuantity: beforeDoc.quantityOnHand,
          newQuantity: updated.quantityOnHand,
          previousReservedQuantity: beforeDoc.reservedQuantity,
          newReservedQuantity: updated.reservedQuantity,
          previousDamagedQuantity: beforeDoc.damagedQuantity,
          newDamagedQuantity: updated.damagedQuantity,
          performedBy: req.user._id,
          notes: notes || `${transactionType} (${adjustmentType})`,
        },
      ],
      opts
    );

    await recordActivity(
      {
        companyId: existing.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'inventory.adjust',
        resourceType: 'Inventory',
        resourceId: existing._id,
        req,
        metadata: {
          sku: existing.sku,
          adjustmentType,
          quantity: qty,
          reference: txn.reference,
        },
      },
      session
    );

    return { updatedItem: updated, transaction: txn };
  });

  await emitAndNotifyStockChange({
    companyId: existing.companyId,
    item: updatedItem,
    previousAvailable,
    actorUserId: req.user._id,
    notificationType: 'stock_adjustment',
    notificationTitle: `Stock adjusted: ${updatedItem.sku}`,
    notificationMessage: `${transaction.transactionType} of ${qty} ${updatedItem.unit} on ${updatedItem.name} (${updatedItem.sku}). Available: ${updatedItem.availableQuantity}.`,
    dedupKey: `stock_adj:${transaction._id}`,
  });

  const details = await getInventoryById(updatedItem._id, req);
  return {
    ...details,
    transaction: transaction.toJSON(),
  };
}

export async function transferInventoryStock(payload, req) {
  const { sourceInventoryId, destinationWarehouseId, quantity, notes = '' } = payload;
  const qty = Number(quantity);

  const sourceItem = await Inventory.findById(sourceInventoryId);
  if (!sourceItem) {
    throw new AppError('Source inventory item not found', 404, [], 'NOT_FOUND');
  }

  await assertAuthorizedWarehouse(sourceItem.warehouseId, req);
  const destWarehouse = await assertAuthorizedWarehouse(destinationWarehouseId, req);

  if (String(sourceItem.companyId) !== String(destWarehouse.companyId)) {
    throw new AppError('Cross-company stock transfers are forbidden', 403, [], 'CROSS_TENANT_FORBIDDEN');
  }

  if (String(sourceItem.warehouseId) === String(destinationWarehouseId)) {
    throw new AppError(
      'Source and destination warehouses must be different',
      400,
      [],
      'SAME_WAREHOUSE_TRANSFER'
    );
  }

  if (sourceItem.status === 'archived') {
    throw new AppError('Cannot transfer stock from an archived item', 409, [], 'ITEM_ARCHIVED');
  }

  const prevSourceAvailable = sourceItem.availableQuantity;
  const transferBatch = generateTxnReference('TRF');

  const { updatedSource, updatedDest, outTxn, inTxn } = await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    const beforeSource = await Inventory.findOne(
      { _id: sourceItem._id, companyId: sourceItem.companyId },
      null,
      opts
    );

    const deducted = await Inventory.findOneAndUpdate(
      {
        _id: sourceItem._id,
        companyId: sourceItem.companyId,
        $expr: {
          $gte: [
            { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] },
            qty,
          ],
        },
      },
      { $inc: { quantityOnHand: -qty } },
      { new: true, ...opts }
    );

    if (!deducted) {
      throw new AppError(
        'Insufficient available stock in source warehouse for transfer',
        409,
        [],
        'INSUFFICIENT_STOCK'
      );
    }

    let beforeDest = await Inventory.findOne(
      {
        companyId: sourceItem.companyId,
        warehouseId: destWarehouse._id,
        sku: sourceItem.sku,
      },
      null,
      opts
    );

    let destItem;
    const prevDestQty = beforeDest ? beforeDest.quantityOnHand : 0;
    const prevDestReserved = beforeDest ? beforeDest.reservedQuantity : 0;
    const prevDestDamaged = beforeDest ? beforeDest.damagedQuantity : 0;

    if (beforeDest) {
      destItem = await Inventory.findOneAndUpdate(
        { _id: beforeDest._id },
        { $inc: { quantityOnHand: qty } },
        { new: true, ...opts }
      );
    } else {
      const [createdDest] = await Inventory.create(
        [
          {
            companyId: sourceItem.companyId,
            warehouseId: destWarehouse._id,
            customerId: sourceItem.customerId,
            sku: sourceItem.sku,
            name: sourceItem.name,
            description: sourceItem.description,
            category: sourceItem.category,
            quantityOnHand: qty,
            reservedQuantity: 0,
            damagedQuantity: 0,
            minStockLevel: sourceItem.minStockLevel,
            unit: sourceItem.unit,
            unitWeightKg: sourceItem.unitWeightKg,
            binLocation: '',
            status: 'active',
          },
        ],
        opts
      );
      destItem = createdDest;
    }

    const [createdOutTxn, createdInTxn] = await InventoryTransaction.create(
      [
        {
          reference: `${transferBatch}-OUT`,
          companyId: sourceItem.companyId,
          warehouseId: sourceItem.warehouseId,
          relatedWarehouseId: destWarehouse._id,
          inventoryId: deducted._id,
          sku: deducted.sku,
          itemName: deducted.name,
          transactionType: 'Stock Transfer',
          direction: 'out',
          quantity: qty,
          previousQuantity: beforeSource.quantityOnHand,
          newQuantity: deducted.quantityOnHand,
          previousReservedQuantity: beforeSource.reservedQuantity,
          newReservedQuantity: deducted.reservedQuantity,
          previousDamagedQuantity: beforeSource.damagedQuantity,
          newDamagedQuantity: deducted.damagedQuantity,
          performedBy: req.user._id,
          notes: notes || `Transfer to ${destWarehouse.name} (${destWarehouse.code})`,
        },
        {
          reference: `${transferBatch}-IN`,
          companyId: sourceItem.companyId,
          warehouseId: destWarehouse._id,
          relatedWarehouseId: sourceItem.warehouseId,
          inventoryId: destItem._id,
          sku: destItem.sku,
          itemName: destItem.name,
          transactionType: 'Stock Transfer',
          direction: 'in',
          quantity: qty,
          previousQuantity: prevDestQty,
          newQuantity: destItem.quantityOnHand,
          previousReservedQuantity: prevDestReserved,
          newReservedQuantity: destItem.reservedQuantity,
          previousDamagedQuantity: prevDestDamaged,
          newDamagedQuantity: destItem.damagedQuantity,
          performedBy: req.user._id,
          notes: notes || `Transfer from warehouse ${String(sourceItem.warehouseId)}`,
        },
      ],
      opts
    );

    await recordActivity(
      {
        companyId: sourceItem.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'inventory.transfer',
        resourceType: 'Inventory',
        resourceId: deducted._id,
        req,
        metadata: {
          sku: deducted.sku,
          quantity: qty,
          sourceWarehouseId: String(sourceItem.warehouseId),
          destinationWarehouseId: String(destWarehouse._id),
          reference: transferBatch,
        },
      },
      session
    );

    return {
      updatedSource: deducted,
      updatedDest: destItem,
      outTxn: createdOutTxn,
      inTxn: createdInTxn,
    };
  });

  await Promise.all([
    emitAndNotifyStockChange({
      companyId: sourceItem.companyId,
      item: updatedSource,
      previousAvailable: prevSourceAvailable,
      actorUserId: req.user._id,
      notificationType: 'stock_transfer',
      notificationTitle: `Stock transferred: ${updatedSource.sku}`,
      notificationMessage: `Transferred ${qty} ${updatedSource.unit} of ${updatedSource.name} (${updatedSource.sku}) to ${destWarehouse.name}.`,
      dedupKey: `stock_transfer:${transferBatch}`,
    }),
    emitAndNotifyStockChange({
      companyId: sourceItem.companyId,
      item: updatedDest,
      previousAvailable: undefined,
      actorUserId: req.user._id,
    }),
  ]);

  return {
    sourceItem: updatedSource.toJSON(),
    destinationItem: updatedDest.toJSON(),
    transactions: [outTxn.toJSON(), inTxn.toJSON()],
  };
}

export async function listInventoryTransactions(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt'], 'createdAt');
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;

  const filter = buildTenantFilter(req);
  const authorizedWarehouseIds = await getAuthorizedWarehouseIds(req);

  if (authorizedWarehouseIds !== null) {
    if (query.warehouseId && !authorizedWarehouseIds.includes(String(query.warehouseId))) {
      throw new AppError('Access denied for this warehouse', 403, [], 'WAREHOUSE_SCOPE_DENIED');
    }
    filter.warehouseId = query.warehouseId || { $in: authorizedWarehouseIds };
  } else if (query.warehouseId) {
    filter.warehouseId = query.warehouseId;
  }

  if (query.inventoryId) filter.inventoryId = query.inventoryId;
  if (query.shipmentId) filter.shipmentId = query.shipmentId;
  if (query.transactionType) filter.transactionType = query.transactionType;

  if (query.dateFrom || query.dateTo) {
    filter.createdAt = {};
    if (query.dateFrom) filter.createdAt.$gte = new Date(query.dateFrom);
    if (query.dateTo) filter.createdAt.$lte = new Date(query.dateTo);
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [
      { reference: searchRegex },
      { sku: searchRegex },
      { itemName: searchRegex },
      { notes: searchRegex },
    ];
  }

  const [transactions, total] = await Promise.all([
    InventoryTransaction.find(filter)
      .populate('warehouseId', 'name code')
      .populate('relatedWarehouseId', 'name code')
      .populate('inventoryId', 'sku name unit')
      .populate('shipmentId', 'trackingNumber status')
      .populate('performedBy', 'name email role')
      .sort({ createdAt: sortOrder })
      .skip(skip)
      .limit(limit),
    InventoryTransaction.countDocuments(filter),
  ]);

  return {
    transactions: transactions.map((t) => t.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

/**
 * Reserves inventory items for a warehouse-fulfilled shipment.
 * Must be called inside a MongoDB transaction session when supported.
 */
export async function reserveInventoryForShipment({
  companyId,
  warehouseId,
  items,
  shipment,
  actorUserId,
  session = null,
}) {
  const opts = session ? { session } : {};
  const reservedEntries = [];

  for (const line of items) {
    const qty = Number(line.quantity);
    if (!qty || qty < 1) {
      throw new AppError('Reservation quantity must be at least 1', 400, [], 'INVALID_QUANTITY');
    }

    const beforeDoc = await Inventory.findOne(
      {
        _id: line.inventoryId,
        companyId,
        warehouseId,
        status: 'active',
      },
      null,
      opts
    );

    if (!beforeDoc) {
      throw new AppError(
        'Inventory item not found or inactive in the specified warehouse',
        404,
        [],
        'INVENTORY_NOT_FOUND'
      );
    }

    const updated = await Inventory.findOneAndUpdate(
      {
        _id: beforeDoc._id,
        companyId,
        warehouseId,
        status: 'active',
        $expr: {
          $gte: [
            { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] },
            qty,
          ],
        },
      },
      { $inc: { reservedQuantity: qty } },
      { new: true, ...opts }
    );

    if (!updated) {
      throw new AppError(
        `Insufficient available stock for SKU '${beforeDoc.sku}'`,
        409,
        [],
        'INSUFFICIENT_STOCK'
      );
    }

    await InventoryTransaction.create(
      [
        {
          reference: generateTxnReference('RES'),
          companyId,
          warehouseId,
          inventoryId: updated._id,
          sku: updated.sku,
          itemName: updated.name,
          transactionType: 'Shipment Reservation',
          direction: 'out',
          quantity: qty,
          previousQuantity: beforeDoc.quantityOnHand,
          newQuantity: updated.quantityOnHand,
          previousReservedQuantity: beforeDoc.reservedQuantity,
          newReservedQuantity: updated.reservedQuantity,
          previousDamagedQuantity: beforeDoc.damagedQuantity,
          newDamagedQuantity: updated.damagedQuantity,
          shipmentId: shipment._id,
          performedBy: actorUserId,
          notes: `Reserved for shipment ${shipment.trackingNumber}`,
        },
      ],
      opts
    );

    reservedEntries.push({
      inventoryId: updated._id,
      warehouseId,
      sku: updated.sku,
      name: updated.name,
      quantity: qty,
      reservationStatus: 'reserved',
      previousAvailable: beforeDoc.availableQuantity,
      updatedItem: updated,
    });
  }

  return reservedEntries;
}

/**
 * Releases previously reserved stock when a shipment is cancelled or returned.
 */
export async function releaseInventoryForShipment({
  companyId,
  shipment,
  actorUserId,
  reason = 'Shipment cancelled',
  session = null,
}) {
  const opts = session ? { session } : {};
  const releasedEntries = [];

  for (const line of shipment.inventoryItems || []) {
    if (line.reservationStatus !== 'reserved') continue;

    const qty = Number(line.quantity);
    const beforeDoc = await Inventory.findOne(
      { _id: line.inventoryId, companyId },
      null,
      opts
    );
    if (!beforeDoc) continue;

    const releaseQty = Math.min(qty, beforeDoc.reservedQuantity);
    if (releaseQty <= 0) continue;

    const updated = await Inventory.findOneAndUpdate(
      {
        _id: beforeDoc._id,
        companyId,
        reservedQuantity: { $gte: releaseQty },
      },
      { $inc: { reservedQuantity: -releaseQty } },
      { new: true, ...opts }
    );

    if (updated) {
      await InventoryTransaction.create(
        [
          {
            reference: generateTxnReference('REL'),
            companyId,
            warehouseId: beforeDoc.warehouseId,
            inventoryId: updated._id,
            sku: updated.sku,
            itemName: updated.name,
            transactionType: 'Shipment Release',
            direction: 'in',
            quantity: releaseQty,
            previousQuantity: beforeDoc.quantityOnHand,
            newQuantity: updated.quantityOnHand,
            previousReservedQuantity: beforeDoc.reservedQuantity,
            newReservedQuantity: updated.reservedQuantity,
            previousDamagedQuantity: beforeDoc.damagedQuantity,
            newDamagedQuantity: updated.damagedQuantity,
            shipmentId: shipment._id,
            performedBy: actorUserId,
            notes: `${reason} (${shipment.trackingNumber})`,
          },
        ],
        opts
      );

      line.reservationStatus = 'released';
      releasedEntries.push({
        updatedItem: updated,
        previousAvailable: beforeDoc.availableQuantity,
      });
    }
  }

  return releasedEntries;
}

/**
 * Finalizes (deducts) reserved stock from quantityOnHand when a warehouse-fulfilled
 * shipment is delivered.
 */
export async function commitReservedInventoryOnDelivery({
  companyId,
  shipment,
  actorUserId,
  session = null,
}) {
  const opts = session ? { session } : {};
  const committedEntries = [];

  for (const line of shipment.inventoryItems || []) {
    if (line.reservationStatus !== 'reserved') continue;

    const qty = Number(line.quantity);
    const beforeDoc = await Inventory.findOne(
      { _id: line.inventoryId, companyId },
      null,
      opts
    );
    if (!beforeDoc) continue;

    const deductQty = Math.min(qty, beforeDoc.reservedQuantity, beforeDoc.quantityOnHand);
    if (deductQty <= 0) continue;

    const updated = await Inventory.findOneAndUpdate(
      {
        _id: beforeDoc._id,
        companyId,
        reservedQuantity: { $gte: deductQty },
        quantityOnHand: { $gte: deductQty },
      },
      { $inc: { reservedQuantity: -deductQty, quantityOnHand: -deductQty } },
      { new: true, ...opts }
    );

    if (updated) {
      await InventoryTransaction.create(
        [
          {
            reference: generateTxnReference('OUT'),
            companyId,
            warehouseId: beforeDoc.warehouseId,
            inventoryId: updated._id,
            sku: updated.sku,
            itemName: updated.name,
            transactionType: 'Stock Out',
            direction: 'out',
            quantity: deductQty,
            previousQuantity: beforeDoc.quantityOnHand,
            newQuantity: updated.quantityOnHand,
            previousReservedQuantity: beforeDoc.reservedQuantity,
            newReservedQuantity: updated.reservedQuantity,
            previousDamagedQuantity: beforeDoc.damagedQuantity,
            newDamagedQuantity: updated.damagedQuantity,
            shipmentId: shipment._id,
            performedBy: actorUserId,
            notes: `Fulfilled and delivered for shipment ${shipment.trackingNumber}`,
          },
        ],
        opts
      );

      line.reservationStatus = 'fulfilled';
      committedEntries.push({
        updatedItem: updated,
        previousAvailable: beforeDoc.availableQuantity,
      });
    }
  }

  return committedEntries;
}

export async function emitPostCommitInventoryUpdates(companyId, entries, actorUserId) {
  for (const entry of entries || []) {
    if (!entry?.updatedItem) continue;
    await emitAndNotifyStockChange({
      companyId,
      item: entry.updatedItem,
      previousAvailable: entry.previousAvailable,
      actorUserId,
    });
  }
}
