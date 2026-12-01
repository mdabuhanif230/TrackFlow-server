import mongoose from 'mongoose';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

/**
 * Enforces multi-tenant isolation from authenticated server-side context.
 * Never trusts client-provided companyId for non-super_admin users.
 */
export function enforceTenantScope(req, _res, next) {
  if (!req.user) {
    return next(new AppError('Authentication required', 401, [], 'UNAUTHORIZED'));
  }

  if (req.user.role === ROLES.SUPER_ADMIN) {
    req.isSuperAdmin = true;
    const requestedCompanyId = req.query?.companyId || req.params?.companyId || null;
    if (requestedCompanyId && !mongoose.Types.ObjectId.isValid(requestedCompanyId)) {
      return next(new AppError('Invalid companyId format', 400, [], 'INVALID_TENANT_ID'));
    }
    req.tenantId = requestedCompanyId ? String(requestedCompanyId) : null;
    logger.info('Super admin authorized access', {
      userId: String(req.user._id),
      route: req.originalUrl,
      scopedCompanyId: req.tenantId,
    });
    return next();
  }

  if (!req.user.companyId) {
    return next(
      new AppError('Tenant context is required for this resource', 403, [], 'TENANT_REQUIRED')
    );
  }

  // Strip any client-supplied companyId so it can never override server-derived tenantId
  if (req.body && typeof req.body === 'object' && 'companyId' in req.body) {
    delete req.body.companyId;
  }

  req.isSuperAdmin = false;
  req.tenantId = String(req.user.companyId);
  req.tenantScope = {
    companyId: req.user.companyId,
    assignedBranchIds: req.user.assignedBranchIds || [],
    assignedWarehouseIds: req.user.assignedWarehouseIds || [],
  };

  return next();
}

export function buildTenantFilter(req, extraFilter = {}) {
  if (req.isSuperAdmin) {
    return req.tenantId ? { ...extraFilter, companyId: req.tenantId } : { ...extraFilter };
  }
  return { ...extraFilter, companyId: req.tenantId };
}

export function assertTenantAccess(resourceCompanyId, req) {
  if (req.isSuperAdmin) return;
  const resolvedId = resourceCompanyId?._id || resourceCompanyId;
  if (!resolvedId || String(resolvedId) !== String(req.tenantId)) {
    throw new AppError('Resource not found', 404, [], 'NOT_FOUND');
  }
}

export function assertBranchAccess(branchId, req) {
  if (req.isSuperAdmin || req.user.role === ROLES.COMPANY_ADMIN) return;
  if (req.user.role === ROLES.BRANCH_MANAGER) {
    const allowed = (req.user.assignedBranchIds || []).map(String);
    if (!allowed.includes(String(branchId))) {
      throw new AppError('Access denied for this branch', 403, [], 'BRANCH_SCOPE_DENIED');
    }
  }
}

export function assertWarehouseAccess(warehouseId, req) {
  if (req.isSuperAdmin || req.user.role === ROLES.COMPANY_ADMIN) return;
  if (req.user.role === ROLES.WAREHOUSE_MANAGER) {
    const allowed = (req.user.assignedWarehouseIds || []).map(String);
    if (!allowed.includes(String(warehouseId))) {
      throw new AppError('Access denied for this warehouse', 403, [], 'WAREHOUSE_SCOPE_DENIED');
    }
  }
}
