import { Warehouse } from '../models/Warehouse.model.js';
import { Branch } from '../models/Branch.model.js';
import { User } from '../models/User.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  assertWarehouseAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';
import { assertUsageLimit } from './subscription.service.js';

async function validateWarehouseRefs(companyId, { branchId, managerId }) {
  if (branchId) {
    const branch = await Branch.findOne({ _id: branchId, companyId });
    if (!branch) {
      throw new AppError('Branch not found in this company', 404, [], 'INVALID_BRANCH');
    }
  }
  if (managerId) {
    const user = await User.findOne({ _id: managerId, companyId, isActive: true });
    if (!user) {
      throw new AppError('Warehouse manager not found or inactive in this company', 404, [], 'INVALID_USER');
    }
  }
}

export async function listWarehouses(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'name', 'code', 'totalCapacityUnits'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.WAREHOUSE_MANAGER) {
    filter._id = { $in: req.user.assignedWarehouseIds || [] };
  } else if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter.branchId = { $in: req.user.assignedBranchIds || [] };
  }

  if (query.status) filter.status = query.status;
  if (query.branchId) filter.branchId = query.branchId;

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [
      { name: searchRegex },
      { code: searchRegex },
      { 'address.city': searchRegex },
    ];
  }

  const [warehouses, total] = await Promise.all([
    Warehouse.find(filter)
      .populate('branchId', 'name code')
      .populate('managerId', 'name email phone')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Warehouse.countDocuments(filter),
  ]);

  return {
    warehouses: warehouses.map((w) => w.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getWarehouseById(warehouseId, req) {
  const warehouse = await Warehouse.findById(warehouseId)
    .populate('branchId', 'name code')
    .populate('managerId', 'name email phone role');

  if (!warehouse) {
    throw new AppError('Warehouse not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(warehouse.companyId, req);
  assertWarehouseAccess(warehouse._id, req);
  if (warehouse.branchId && req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(warehouse.branchId._id || warehouse.branchId, req);
  }

  const [activeShipmentsCount, recentShipments] = await Promise.all([
    Shipment.countDocuments({
      companyId: warehouse.companyId,
      currentWarehouseId: warehouse._id,
      status: { $nin: ['Delivered', 'Returned', 'Cancelled'] },
    }),
    Shipment.find({
      companyId: warehouse.companyId,
      currentWarehouseId: warehouse._id,
    })
      .select('trackingNumber status serviceType recipient.name recipient.address.city createdAt')
      .sort({ createdAt: -1 })
      .limit(10),
  ]);

  return {
    warehouse: warehouse.toJSON(),
    shipmentOverview: {
      activeShipmentsCount,
      recentShipments: recentShipments.map((s) => s.toJSON()),
    },
  };
}

export async function createWarehouse(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required', 400, [], 'TENANT_REQUIRED');
  }

  await assertUsageLimit(companyId, 'warehouses');

  const duplicate = await Warehouse.exists({ companyId, code: payload.code.toUpperCase() });
  if (duplicate) {
    throw new AppError('Warehouse code already exists in this company', 409, [], 'DUPLICATE_WAREHOUSE_CODE');
  }

  await validateWarehouseRefs(companyId, payload);

  const warehouse = await Warehouse.create({
    ...payload,
    companyId,
  });

  if (payload.managerId) {
    await User.updateOne(
      { _id: payload.managerId },
      { $addToSet: { assignedWarehouseIds: warehouse._id } }
    );
  }

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'warehouse.create',
    resourceType: 'Warehouse',
    resourceId: warehouse._id,
    req,
    metadata: { name: warehouse.name, code: warehouse.code },
  });

  return getWarehouseById(warehouse._id, req);
}

export async function updateWarehouse(warehouseId, updates, req) {
  const warehouse = await Warehouse.findById(warehouseId);
  if (!warehouse) {
    throw new AppError('Warehouse not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(warehouse.companyId, req);
  assertWarehouseAccess(warehouse._id, req);

  if (updates.code && updates.code.toUpperCase() !== warehouse.code) {
    const duplicate = await Warehouse.exists({
      companyId: warehouse.companyId,
      code: updates.code.toUpperCase(),
      _id: { $ne: warehouse._id },
    });
    if (duplicate) {
      throw new AppError('Warehouse code already exists in this company', 409, [], 'DUPLICATE_WAREHOUSE_CODE');
    }
  }

  await validateWarehouseRefs(warehouse.companyId, updates);

  const { address, ...rest } = updates;
  Object.assign(warehouse, rest);
  if (address) {
    warehouse.address = { ...(warehouse.address?.toObject?.() || warehouse.address || {}), ...address };
  }

  if (warehouse.usedCapacityUnits > warehouse.totalCapacityUnits) {
    throw new AppError('Used capacity cannot exceed total capacity', 400, [], 'INVALID_CAPACITY');
  }

  await warehouse.save();

  if (updates.managerId) {
    await User.updateOne(
      { _id: updates.managerId },
      { $addToSet: { assignedWarehouseIds: warehouse._id } }
    );
  }

  await recordActivity({
    companyId: warehouse.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'warehouse.update',
    resourceType: 'Warehouse',
    resourceId: warehouse._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return getWarehouseById(warehouse._id, req);
}

export async function updateWarehouseStatus(warehouseId, status, req) {
  const warehouse = await Warehouse.findById(warehouseId);
  if (!warehouse) {
    throw new AppError('Warehouse not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(warehouse.companyId, req);

  warehouse.status = status;
  await warehouse.save();

  await recordActivity({
    companyId: warehouse.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'warehouse.status_update',
    resourceType: 'Warehouse',
    resourceId: warehouse._id,
    req,
    metadata: { status },
  });

  return getWarehouseById(warehouse._id, req);
}
