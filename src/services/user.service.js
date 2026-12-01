import { User } from '../models/User.model.js';
import { Branch } from '../models/Branch.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import { assertTenantAccess, buildTenantFilter } from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';
import { assertUsageLimit } from './subscription.service.js';

export async function listUsers(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'name', 'role'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);

  if (query.role) {
    filter.role = query.role;
  }
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true' || query.isActive === true;
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [{ name: searchRegex }, { email: searchRegex }, { phone: searchRegex }];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .populate('assignedBranchIds', 'name code')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    User.countDocuments(filter),
  ]);

  return {
    users: users.map((u) => u.toSafeObject()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getUserById(userId, req) {
  const user = await User.findById(userId).populate('assignedBranchIds', 'name code');
  if (!user) {
    throw new AppError('User not found', 404, [], 'NOT_FOUND');
  }
  if (String(user._id) !== String(req.user._id)) {
    assertTenantAccess(user.companyId, req);
  }
  return user.toSafeObject();
}

export async function createCompanyUser(payload, req) {
  const targetCompanyId = req.isSuperAdmin ? payload.companyId || req.tenantId : req.tenantId;

  if (!req.isSuperAdmin && payload.role === ROLES.SUPER_ADMIN) {
    throw new AppError('Only Super Admin can create Super Admin accounts', 403, [], 'FORBIDDEN');
  }

  if (payload.role !== ROLES.SUPER_ADMIN && !targetCompanyId) {
    throw new AppError('Company context is required for tenant users', 400, [], 'TENANT_REQUIRED');
  }

  const existing = await User.exists({ email: payload.email.toLowerCase() });
  if (existing) {
    throw new AppError('An account with this email already exists', 409, [], 'DUPLICATE_EMAIL');
  }

  if (payload.role !== ROLES.SUPER_ADMIN && targetCompanyId) {
    await assertUsageLimit(targetCompanyId, 'users');
  }

  if (payload.assignedBranchIds?.length) {
    const validCount = await Branch.countDocuments({
      _id: { $in: payload.assignedBranchIds },
      companyId: targetCompanyId,
    });
    if (validCount !== new Set(payload.assignedBranchIds).size) {
      throw new AppError('One or more branches do not belong to this company', 400, [], 'INVALID_BRANCH');
    }
  }

  const user = await User.create({
    name: payload.name,
    email: payload.email.toLowerCase(),
    password: payload.password,
    phone: payload.phone || '',
    role: payload.role,
    companyId: payload.role === ROLES.SUPER_ADMIN ? null : targetCompanyId,
    assignedBranchIds: payload.assignedBranchIds || [],
    assignedWarehouseIds: payload.assignedWarehouseIds || [],
    isActive: payload.isActive ?? true,
    isEmailVerified: true,
  });

  await recordActivity({
    companyId: user.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'user.create',
    resourceType: 'User',
    resourceId: user._id,
    req,
    metadata: { role: user.role, email: user.email },
  });

  return getUserById(user._id, req);
}

export async function updateUserById(userId, updates, req) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(user.companyId, req);

  if (!req.isSuperAdmin && updates.role === ROLES.SUPER_ADMIN) {
    throw new AppError('Insufficient permissions to assign super_admin role', 403, [], 'FORBIDDEN');
  }

  if (updates.assignedBranchIds?.length && user.companyId) {
    const validCount = await Branch.countDocuments({
      _id: { $in: updates.assignedBranchIds },
      companyId: user.companyId,
    });
    if (validCount !== new Set(updates.assignedBranchIds).size) {
      throw new AppError('One or more branches do not belong to this company', 400, [], 'INVALID_BRANCH');
    }
  }

  Object.assign(user, updates);
  await user.save();

  await recordActivity({
    companyId: user.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'user.update',
    resourceType: 'User',
    resourceId: user._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return getUserById(user._id, req);
}

export async function updateUserStatus(userId, isActive, req) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(user.companyId, req);

  if (String(user._id) === String(req.user._id) && !isActive) {
    throw new AppError('You cannot deactivate your own account', 400, [], 'SELF_DEACTIVATE');
  }

  user.isActive = isActive;
  await user.save();

  await recordActivity({
    companyId: user.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'user.status_update',
    resourceType: 'User',
    resourceId: user._id,
    req,
    metadata: { isActive },
  });

  return getUserById(user._id, req);
}
