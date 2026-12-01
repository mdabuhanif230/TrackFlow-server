import crypto from 'crypto';
import mongoose from 'mongoose';
import { Customer } from '../models/Customer.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import { assertTenantAccess, buildTenantFilter } from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';

async function generateCustomerCode(companyId) {
  for (let i = 0; i < 10; i += 1) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 6);
    const candidate = `CUS-${suffix}`;
    if (!(await Customer.exists({ companyId, customerCode: candidate }))) {
      return candidate;
    }
  }
  return `CUS-${Date.now().toString(36).toUpperCase()}`;
}

export async function listCustomers(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'name', 'customerCode'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    filter.userId = req.user._id;
  }

  if (query.customerType) {
    filter.customerType = query.customerType;
  }
  if (query.status) {
    filter.status = query.status;
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [
      { name: searchRegex },
      { businessName: searchRegex },
      { phone: searchRegex },
      { email: searchRegex },
      { customerCode: searchRegex },
    ];
  }

  const [customers, total] = await Promise.all([
    Customer.find(filter).sort(sort).skip(skip).limit(limit),
    Customer.countDocuments(filter),
  ]);

  return {
    customers: customers.map((c) => c.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getCustomerDetails(customerId, req) {
  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new AppError('Customer not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(customer.companyId, req);

  if (
    req.user.role === ROLES.BUSINESS_CUSTOMER &&
    String(customer.userId) !== String(req.user._id)
  ) {
    throw new AppError('Customer not found', 404, [], 'NOT_FOUND');
  }

  let shipments = [];
  const stats = {
    totalShipments: 0,
    deliveredShipments: 0,
    activeShipments: 0,
    cancelledOrFailed: 0,
    totalShippingCost: 0,
    totalCodAmount: 0,
  };

  if (mongoose.models.Shipment) {
    const ShipmentModel = mongoose.models.Shipment;
    const [recentShipments, agg] = await Promise.all([
      ShipmentModel.find({ companyId: customer.companyId, customerId: customer._id })
        .sort({ createdAt: -1 })
        .limit(20),
      ShipmentModel.aggregate([
        {
          $match: {
            companyId: new mongoose.Types.ObjectId(customer.companyId),
            customerId: new mongoose.Types.ObjectId(customer._id),
          },
        },
        {
          $group: {
            _id: null,
            totalShipments: { $sum: 1 },
            deliveredShipments: {
              $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] },
            },
            cancelledOrFailed: {
              $sum: { $cond: [{ $in: ['$status', ['Cancelled', 'Failed', 'Returned']] }, 1, 0] },
            },
            totalShippingCost: { $sum: { $ifNull: ['$pricing.deliveryFee', 0] } },
            totalCodAmount: { $sum: { $ifNull: ['$pricing.codAmount', 0] } },
          },
        },
      ]),
    ]);

    shipments = recentShipments.map((s) => s.toJSON());
    if (agg[0]) {
      stats.totalShipments = agg[0].totalShipments;
      stats.deliveredShipments = agg[0].deliveredShipments;
      stats.cancelledOrFailed = agg[0].cancelledOrFailed;
      stats.activeShipments =
        agg[0].totalShipments - agg[0].deliveredShipments - agg[0].cancelledOrFailed;
      stats.totalShippingCost = agg[0].totalShippingCost;
      stats.totalCodAmount = agg[0].totalCodAmount;
    }
  }

  return {
    customer: customer.toJSON(),
    shipments,
    stats,
  };
}

export async function createCustomer(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required', 400, [], 'TENANT_REQUIRED');
  }

  const customerCode = payload.customerCode
    ? payload.customerCode.toUpperCase()
    : await generateCustomerCode(companyId);

  const duplicate = await Customer.exists({ companyId, customerCode });
  if (duplicate) {
    throw new AppError('Customer code already exists in this company', 409, [], 'DUPLICATE_CUSTOMER_CODE');
  }

  const customer = await Customer.create({
    ...payload,
    companyId,
    customerCode,
  });

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'customer.create',
    resourceType: 'Customer',
    resourceId: customer._id,
    req,
    metadata: { customerCode: customer.customerCode, customerType: customer.customerType },
  });

  return customer.toJSON();
}

export async function updateCustomer(customerId, updates, req) {
  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new AppError('Customer not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(customer.companyId, req);

  if (
    req.user.role === ROLES.BUSINESS_CUSTOMER &&
    String(customer.userId) !== String(req.user._id)
  ) {
    throw new AppError('Customer not found', 404, [], 'NOT_FOUND');
  }

  if (updates.customerCode && updates.customerCode.toUpperCase() !== customer.customerCode) {
    const duplicate = await Customer.exists({
      companyId: customer.companyId,
      customerCode: updates.customerCode.toUpperCase(),
      _id: { $ne: customer._id },
    });
    if (duplicate) {
      throw new AppError('Customer code already exists in this company', 409, [], 'DUPLICATE_CUSTOMER_CODE');
    }
  }

  const { defaultAddress, ...rest } = updates;
  Object.assign(customer, rest);

  if (defaultAddress) {
    customer.defaultAddress = {
      ...(customer.defaultAddress?.toObject?.() || customer.defaultAddress || {}),
      ...defaultAddress,
    };
  }

  if (customer.customerType === 'business' && !customer.businessName?.trim()) {
    throw new AppError('Business name is required for business customers', 400, [], 'VALIDATION_ERROR');
  }

  await customer.save();

  await recordActivity({
    companyId: customer.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'customer.update',
    resourceType: 'Customer',
    resourceId: customer._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return customer.toJSON();
}

export async function updateCustomerStatus(customerId, status, req) {
  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new AppError('Customer not found', 404, [], 'NOT_FOUND');
  }
  assertTenantAccess(customer.companyId, req);

  customer.status = status;
  await customer.save();

  await recordActivity({
    companyId: customer.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'customer.status_update',
    resourceType: 'Customer',
    resourceId: customer._id,
    req,
    metadata: { status },
  });

  return customer.toJSON();
}
