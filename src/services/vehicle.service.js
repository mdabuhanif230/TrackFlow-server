import { Vehicle } from '../models/Vehicle.model.js';
import { Branch } from '../models/Branch.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';

async function validateVehicleRefs(companyId, { branchId, assignedDriverId }) {
  if (branchId) {
    const branch = await Branch.findOne({ _id: branchId, companyId });
    if (!branch) {
      throw new AppError('Branch not found in this company', 404, [], 'INVALID_BRANCH');
    }
  }
  if (assignedDriverId) {
    const agent = await DeliveryAgent.findOne({ _id: assignedDriverId, companyId, isActive: true });
    if (!agent) {
      throw new AppError('Delivery agent not found or inactive in this company', 404, [], 'INVALID_AGENT');
    }
  }
}

export async function listVehicles(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'registrationNumber', 'capacityKg', 'status'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter.branchId = { $in: req.user.assignedBranchIds || [] };
  }

  if (query.type) filter.type = query.type;
  if (query.status) filter.status = query.status;
  if (query.branchId) filter.branchId = query.branchId;
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true' || query.isActive === true;
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [{ registrationNumber: searchRegex }, { makeModel: searchRegex }];
  }

  const [vehicles, total] = await Promise.all([
    Vehicle.find(filter)
      .populate('branchId', 'name code')
      .populate({
        path: 'assignedDriverId',
        select: 'employeeCode phone userId',
        populate: { path: 'userId', select: 'name phone' },
      })
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Vehicle.countDocuments(filter),
  ]);

  return {
    vehicles: vehicles.map((v) => v.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getVehicleById(vehicleId, req) {
  const vehicle = await Vehicle.findById(vehicleId)
    .populate('branchId', 'name code')
    .populate({
      path: 'assignedDriverId',
      select: 'employeeCode phone availabilityStatus userId',
      populate: { path: 'userId', select: 'name email phone' },
    });

  if (!vehicle) {
    throw new AppError('Vehicle not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(vehicle.companyId, req);
  if (vehicle.branchId && req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(vehicle.branchId._id || vehicle.branchId, req);
  }

  return vehicle.toJSON();
}

export async function createVehicle(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required', 400, [], 'TENANT_REQUIRED');
  }

  if (req.user.role === ROLES.BRANCH_MANAGER && payload.branchId) {
    assertBranchAccess(payload.branchId, req);
  }

  const regNo = payload.registrationNumber.toUpperCase();
  const duplicate = await Vehicle.exists({ companyId, registrationNumber: regNo });
  if (duplicate) {
    throw new AppError(
      'Vehicle registration number already exists in this company',
      409,
      [],
      'DUPLICATE_VEHICLE'
    );
  }

  await validateVehicleRefs(companyId, payload);

  const vehicle = await Vehicle.create({
    ...payload,
    companyId,
    registrationNumber: regNo,
  });

  if (payload.assignedDriverId) {
    await DeliveryAgent.updateOne(
      { _id: payload.assignedDriverId, companyId },
      { $set: { vehicleId: vehicle._id } }
    );
  }

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'vehicle.create',
    resourceType: 'Vehicle',
    resourceId: vehicle._id,
    req,
    metadata: { registrationNumber: vehicle.registrationNumber, type: vehicle.type },
  });

  return getVehicleById(vehicle._id, req);
}

export async function updateVehicle(vehicleId, updates, req) {
  const vehicle = await Vehicle.findById(vehicleId);
  if (!vehicle) {
    throw new AppError('Vehicle not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(vehicle.companyId, req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    if (vehicle.branchId) assertBranchAccess(vehicle.branchId, req);
    if (updates.branchId) assertBranchAccess(updates.branchId, req);
  }

  if (
    updates.registrationNumber &&
    updates.registrationNumber.toUpperCase() !== vehicle.registrationNumber
  ) {
    const duplicate = await Vehicle.exists({
      companyId: vehicle.companyId,
      registrationNumber: updates.registrationNumber.toUpperCase(),
      _id: { $ne: vehicle._id },
    });
    if (duplicate) {
      throw new AppError(
        'Vehicle registration number already exists in this company',
        409,
        [],
        'DUPLICATE_VEHICLE'
      );
    }
  }

  await validateVehicleRefs(vehicle.companyId, updates);

  Object.assign(vehicle, updates);
  await vehicle.save();

  if (updates.assignedDriverId !== undefined) {
    await DeliveryAgent.updateMany(
      { companyId: vehicle.companyId, vehicleId: vehicle._id, _id: { $ne: updates.assignedDriverId } },
      { $set: { vehicleId: null } }
    );
    if (updates.assignedDriverId) {
      await DeliveryAgent.updateOne(
        { _id: updates.assignedDriverId, companyId: vehicle.companyId },
        { $set: { vehicleId: vehicle._id } }
      );
    }
  }

  await recordActivity({
    companyId: vehicle.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'vehicle.update',
    resourceType: 'Vehicle',
    resourceId: vehicle._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return getVehicleById(vehicle._id, req);
}

export async function updateVehicleStatus(vehicleId, payload, req) {
  const vehicle = await Vehicle.findById(vehicleId);
  if (!vehicle) {
    throw new AppError('Vehicle not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(vehicle.companyId, req);

  if (payload.status !== undefined) {
    vehicle.status = payload.status;
  }
  if (payload.isActive !== undefined) {
    vehicle.isActive = payload.isActive;
    if (!payload.isActive && payload.status === undefined) {
      vehicle.status = 'inactive';
    }
  }

  await vehicle.save();

  await recordActivity({
    companyId: vehicle.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'vehicle.status_update',
    resourceType: 'Vehicle',
    resourceId: vehicle._id,
    req,
    metadata: payload,
  });

  return getVehicleById(vehicle._id, req);
}

export async function addVehicleMaintenance(vehicleId, record, req) {
  const vehicle = await Vehicle.findById(vehicleId);
  if (!vehicle) {
    throw new AppError('Vehicle not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(vehicle.companyId, req);

  vehicle.maintenanceRecords.unshift(record);
  await vehicle.save();

  return getVehicleById(vehicle._id, req);
}
