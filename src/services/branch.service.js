import mongoose from 'mongoose';
import { Branch } from '../models/Branch.model.js';
import { User } from '../models/User.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';
import { assertUsageLimit } from './subscription.service.js';

async function validateCompanyUsers(companyId, userIds) {
  const uniqueIds = [...new Set(userIds.filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return [];

  const users = await User.find({
    _id: { $in: uniqueIds },
    companyId,
    isActive: true,
  }).select('_id');

  if (users.length !== uniqueIds.length) {
    throw new AppError(
      'One or more assigned users do not belong to this company or are inactive',
      400,
      [],
      'INVALID_BRANCH_USER'
    );
  }

  return uniqueIds;
}

async function syncUsersBranchMembership(branchId, userIds) {
  const uniqueIds = [...new Set((userIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length > 0) {
    await User.updateMany(
      { _id: { $in: uniqueIds } },
      { $addToSet: { assignedBranchIds: branchId } }
    );
  }
}

export async function listBranches(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'name', 'code', 'type'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter._id = { $in: req.user.assignedBranchIds || [] };
  }

  if (query.type) {
    filter.type = query.type;
  }
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true' || query.isActive === true;
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [
      { name: searchRegex },
      { code: searchRegex },
      { phone: searchRegex },
      { 'address.city': searchRegex },
    ];
  }

  const [branches, total] = await Promise.all([
    Branch.find(filter)
      .populate('managerId', 'name email phone role')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Branch.countDocuments(filter),
  ]);

  return {
    branches: branches.map((b) => b.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getBranchById(branchId, req) {
  const branch = await Branch.findById(branchId)
    .populate('managerId', 'name email phone role')
    .populate('assignedUserIds', 'name email phone role isActive');

  if (!branch) {
    throw new AppError('Branch not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(branch.companyId, req);
  assertBranchAccess(branch._id, req);

  return branch.toJSON();
}

export async function createBranch(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required to create a branch', 400, [], 'TENANT_REQUIRED');
  }

  await assertUsageLimit(companyId, 'branches');

  const existing = await Branch.exists({ companyId, code: payload.code.toUpperCase() });
  if (existing) {
    throw new AppError('Branch code already exists in this company', 409, [], 'DUPLICATE_BRANCH_CODE');
  }

  const userIdsToValidate = [...(payload.assignedUserIds || [])];
  if (payload.managerId) userIdsToValidate.push(payload.managerId);
  await validateCompanyUsers(companyId, userIdsToValidate);

  const assignedUserIds = [...new Set([...(payload.assignedUserIds || []), payload.managerId].filter(Boolean))];

  const branch = await Branch.create({
    ...payload,
    companyId,
    assignedUserIds,
  });

  await syncUsersBranchMembership(branch._id, assignedUserIds);

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'branch.create',
    resourceType: 'Branch',
    resourceId: branch._id,
    req,
    metadata: { name: branch.name, code: branch.code },
  });

  return getBranchById(branch._id, req);
}

export async function updateBranch(branchId, updates, req) {
  const branch = await Branch.findById(branchId);
  if (!branch) {
    throw new AppError('Branch not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(branch.companyId, req);
  assertBranchAccess(branch._id, req);

  if (updates.code && updates.code.toUpperCase() !== branch.code) {
    const duplicate = await Branch.exists({
      companyId: branch.companyId,
      code: updates.code.toUpperCase(),
      _id: { $ne: branch._id },
    });
    if (duplicate) {
      throw new AppError('Branch code already exists in this company', 409, [], 'DUPLICATE_BRANCH_CODE');
    }
  }

  const userIdsToValidate = [...(updates.assignedUserIds || [])];
  if (updates.managerId) userIdsToValidate.push(updates.managerId);
  if (userIdsToValidate.length > 0) {
    await validateCompanyUsers(branch.companyId, userIdsToValidate);
  }

  const { address, ...rest } = updates;
  Object.assign(branch, rest);

  if (address) {
    branch.address = { ...(branch.address?.toObject?.() || branch.address || {}), ...address };
  }

  if (updates.managerId && !branch.assignedUserIds.map(String).includes(String(updates.managerId))) {
    branch.assignedUserIds.push(updates.managerId);
  }

  await branch.save();

  if (updates.managerId || updates.assignedUserIds) {
    await syncUsersBranchMembership(branch._id, branch.assignedUserIds);
  }

  await recordActivity({
    companyId: branch.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'branch.update',
    resourceType: 'Branch',
    resourceId: branch._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return getBranchById(branch._id, req);
}

export async function updateBranchStatus(branchId, isActive, req) {
  const branch = await Branch.findById(branchId);
  if (!branch) {
    throw new AppError('Branch not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(branch.companyId, req);

  branch.isActive = isActive;
  await branch.save();

  await recordActivity({
    companyId: branch.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'branch.status_update',
    resourceType: 'Branch',
    resourceId: branch._id,
    req,
    metadata: { isActive },
  });

  return getBranchById(branch._id, req);
}

export async function assignBranchUsers(branchId, { managerId, assignedUserIds }, req) {
  const branch = await Branch.findById(branchId);
  if (!branch) {
    throw new AppError('Branch not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(branch.companyId, req);

  const toValidate = [...(assignedUserIds || [])];
  if (managerId) toValidate.push(managerId);
  await validateCompanyUsers(branch.companyId, toValidate);

  if (managerId !== undefined) {
    branch.managerId = managerId || null;
  }
  if (assignedUserIds !== undefined) {
    const merged = [...new Set([...assignedUserIds, branch.managerId].filter(Boolean).map(String))];
    branch.assignedUserIds = merged;
  } else if (managerId) {
    const existing = branch.assignedUserIds.map(String);
    if (!existing.includes(String(managerId))) {
      branch.assignedUserIds.push(managerId);
    }
  }

  await branch.save();
  await syncUsersBranchMembership(branch._id, branch.assignedUserIds);

  return getBranchById(branch._id, req);
}

export async function deleteBranch(branchId, req) {
  const branch = await Branch.findById(branchId);
  if (!branch) {
    throw new AppError('Branch not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(branch.companyId, req);

  const checks = [];
  if (mongoose.models.Shipment) {
    checks.push(
      mongoose.models.Shipment.exists({
        companyId: branch.companyId,
        $or: [{ originBranchId: branch._id }, { destinationBranchId: branch._id }],
      })
    );
  }
  if (mongoose.models.Warehouse) {
    checks.push(mongoose.models.Warehouse.exists({ companyId: branch.companyId, branchId: branch._id }));
  }
  if (mongoose.models.DeliveryAgent) {
    checks.push(mongoose.models.DeliveryAgent.exists({ companyId: branch.companyId, branchId: branch._id }));
  }
  if (mongoose.models.Vehicle) {
    checks.push(mongoose.models.Vehicle.exists({ companyId: branch.companyId, branchId: branch._id }));
  }

  const results = await Promise.all(checks);
  if (results.some(Boolean)) {
    throw new AppError(
      'Cannot delete branch with linked shipments, warehouses, agents, or vehicles. Deactivate it instead.',
      409,
      [],
      'BRANCH_HAS_DEPENDENTS'
    );
  }

  await User.updateMany(
    { companyId: branch.companyId, assignedBranchIds: branch._id },
    { $pull: { assignedBranchIds: branch._id } }
  );
  await branch.deleteOne();

  await recordActivity({
    companyId: branch.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'branch.delete',
    resourceType: 'Branch',
    resourceId: branch._id,
    req,
    metadata: { code: branch.code, name: branch.name },
  });

  return { deletedId: String(branch._id) };
}
