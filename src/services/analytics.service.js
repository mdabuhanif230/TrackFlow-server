import mongoose from 'mongoose';
import { Shipment } from '../models/Shipment.model.js';
import { Customer } from '../models/Customer.model.js';
import { Branch } from '../models/Branch.model.js';
import { Warehouse } from '../models/Warehouse.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { Vehicle } from '../models/Vehicle.model.js';
import { Company } from '../models/Company.model.js';
import { User } from '../models/User.model.js';
import { Inventory } from '../models/Inventory.model.js';
import { InventoryTransaction } from '../models/InventoryTransaction.model.js';
import { ACTIVE_TRIP_STATUSES, DeliveryTrip } from '../models/DeliveryTrip.model.js';
import { Payment } from '../models/Payment.model.js';
import { Settlement } from '../models/Settlement.model.js';
import { Invoice } from '../models/Invoice.model.js';
import { RefundDispute } from '../models/RefundDispute.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import { roundMoney } from '../utils/money.js';
import { buildTenantFilter } from '../middleware/tenant.middleware.js';

export async function getDashboardOverview(req) {
  const baseFilter = buildTenantFilter(req);
  const shipmentFilter = { ...baseFilter };

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    const branchIds = (req.user.assignedBranchIds || []).map((id) => new mongoose.Types.ObjectId(id));
    shipmentFilter.$or = [
      { originBranchId: { $in: branchIds } },
      { destinationBranchId: { $in: branchIds } },
    ];
  } else if (req.user.role === ROLES.WAREHOUSE_MANAGER) {
    shipmentFilter.currentWarehouseId = {
      $in: (req.user.assignedWarehouseIds || []).map((id) => new mongoose.Types.ObjectId(id)),
    };
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await DeliveryAgent.findOne({
      companyId: req.tenantId,
      userId: req.user._id,
    }).select('_id');
    shipmentFilter.assignedAgentId = agent?._id || null;
  } else if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: req.tenantId,
      userId: req.user._id,
    }).distinct('_id');
    shipmentFilter.$or = [
      { createdByUserId: req.user._id },
      { customerId: { $in: ownCustomerIds } },
    ];
  }

  if (shipmentFilter.companyId && typeof shipmentFilter.companyId === 'string') {
    shipmentFilter.companyId = new mongoose.Types.ObjectId(shipmentFilter.companyId);
  }

  const [
    shipmentStats,
    recentShipments,
    totalCustomers,
    totalBranches,
    totalWarehouses,
    activeDeliveryAgents,
    availableVehicles,
  ] = await Promise.all([
    Shipment.aggregate([
      { $match: shipmentFilter },
      {
        $group: {
          _id: null,
          totalShipments: { $sum: 1 },
          pendingShipments: {
            $sum: { $cond: [{ $in: ['$status', ['Pending', 'Confirmed']] }, 1, 0] },
          },
          inTransitShipments: {
            $sum: {
              $cond: [
                {
                  $in: [
                    '$status',
                    ['Picked Up', 'At Warehouse', 'Processing', 'In Transit', 'Out for Delivery'],
                  ],
                },
                1,
                0,
              ],
            },
          },
          deliveredShipments: {
            $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] },
          },
          failedShipments: {
            $sum: { $cond: [{ $in: ['$status', ['Failed', 'Returned', 'Cancelled']] }, 1, 0] },
          },
          totalDeliveryRevenue: { $sum: { $ifNull: ['$pricing.deliveryFee', 0] } },
          totalCodExpected: { $sum: { $ifNull: ['$pricing.codAmount', 0] } },
        },
      },
    ]),
    Shipment.find(shipmentFilter)
      .populate('customerId', 'name customerCode')
      .select('trackingNumber status serviceType recipient.name recipient.address.city pricing.codAmount pricing.deliveryFee createdAt')
      .sort({ createdAt: -1 })
      .limit(8),
    [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER].includes(req.user.role)
      ? Customer.countDocuments({ ...baseFilter, status: 'active' })
      : Promise.resolve(null),
    [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER].includes(req.user.role)
      ? Branch.countDocuments({ ...baseFilter, isActive: true })
      : Promise.resolve(null),
    [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER, ROLES.WAREHOUSE_MANAGER].includes(
      req.user.role
    )
      ? Warehouse.countDocuments({ ...baseFilter, status: 'active' })
      : Promise.resolve(null),
    [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER].includes(req.user.role)
      ? DeliveryAgent.countDocuments({ ...baseFilter, isActive: true })
      : Promise.resolve(null),
    [ROLES.SUPER_ADMIN, ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER].includes(req.user.role)
      ? Vehicle.countDocuments({ ...baseFilter, isActive: true, status: 'available' })
      : Promise.resolve(null),
  ]);

  const agg = shipmentStats[0] || {
    totalShipments: 0,
    pendingShipments: 0,
    inTransitShipments: 0,
    deliveredShipments: 0,
    failedShipments: 0,
    totalDeliveryRevenue: 0,
    totalCodExpected: 0,
  };

  return {
    stats: {
      totalShipments: agg.totalShipments,
      pendingShipments: agg.pendingShipments,
      inTransitShipments: agg.inTransitShipments,
      deliveredShipments: agg.deliveredShipments,
      failedShipments: agg.failedShipments,
      totalDeliveryRevenue: agg.totalDeliveryRevenue,
      totalCodExpected: agg.totalCodExpected,
      totalCustomers,
      totalBranches,
      totalWarehouses,
      activeDeliveryAgents,
      availableVehicles,
    },
    recentShipments: recentShipments.map((s) => s.toJSON()),
  };
}

export async function getPlatformOverview() {
  const [totalCompanies, activeCompanies, totalUsers, totalShipments, deliveredShipments] =
    await Promise.all([
      Company.countDocuments(),
      Company.countDocuments({ isActive: true }),
      User.countDocuments(),
      Shipment.countDocuments(),
      Shipment.countDocuments({ status: 'Delivered' }),
    ]);

  return {
    stats: {
      totalCompanies,
      activeCompanies,
      totalUsers,
      totalShipments,
      deliveredShipments,
    },
  };
}

function resolveDateRange(query = {}) {
  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000 - 1);

  const preset = query.preset || 'last_30_days';
  let from = null;
  let to = endOfToday;

  if (preset === 'today') {
    from = startOfToday;
  } else if (preset === 'yesterday') {
    from = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
    to = new Date(startOfToday.getTime() - 1);
  } else if (preset === 'last_7_days') {
    from = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
  } else if (preset === 'last_30_days') {
    from = new Date(startOfToday.getTime() - 29 * 24 * 60 * 60 * 1000);
  } else if (preset === 'this_month') {
    from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  } else if (preset === 'previous_month') {
    from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 1);
  } else if (preset === 'custom') {
    if (query.dateFrom) from = new Date(query.dateFrom);
    if (query.dateTo) to = new Date(query.dateTo);
  }

  return { preset, from, to };
}

async function buildScopedAnalyticsContext(req, query = {}) {
  const baseFilter = buildTenantFilter(req);
  if (baseFilter.companyId && typeof baseFilter.companyId === 'string') {
    baseFilter.companyId = new mongoose.Types.ObjectId(baseFilter.companyId);
  }

  const company = req.tenantId
    ? await Company.findById(req.tenantId).select('currency timezone')
    : null;
  const currency = company?.currency || 'BDT';
  const timezone = company?.timezone || 'Asia/Dhaka';

  const { preset, from, to } = resolveDateRange(query);
  const dateMatch = {};
  if (from && !Number.isNaN(from.getTime())) dateMatch.$gte = from;
  if (to && !Number.isNaN(to.getTime())) dateMatch.$lte = to;

  // Enforce branch/warehouse/agent/customer scopes so filters cannot expand permissions
  let allowedBranchIds = null;
  if (req.user.role === ROLES.BRANCH_MANAGER) {
    allowedBranchIds = (req.user.assignedBranchIds || []).map((id) => new mongoose.Types.ObjectId(id));
    if (query.branchId && !allowedBranchIds.map(String).includes(String(query.branchId))) {
      throw new AppError('Access denied for this branch filter', 403, [], 'BRANCH_SCOPE_DENIED');
    }
  }

  let allowedWarehouseIds = null;
  if (req.user.role === ROLES.WAREHOUSE_MANAGER) {
    allowedWarehouseIds = (req.user.assignedWarehouseIds || []).map(
      (id) => new mongoose.Types.ObjectId(id)
    );
    if (query.warehouseId && !allowedWarehouseIds.map(String).includes(String(query.warehouseId))) {
      throw new AppError('Access denied for this warehouse filter', 403, [], 'WAREHOUSE_SCOPE_DENIED');
    }
  }

  let scopedAgentId = null;
  if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await DeliveryAgent.findOne({
      companyId: req.tenantId,
      userId: req.user._id,
    }).select('_id');
    scopedAgentId = agent?._id || new mongoose.Types.ObjectId();
    if (query.deliveryAgentId && String(query.deliveryAgentId) !== String(scopedAgentId)) {
      throw new AppError('Access denied for this delivery agent filter', 403, [], 'AGENT_SCOPE_DENIED');
    }
  }

  let scopedCustomerIds = null;
  if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    scopedCustomerIds = await Customer.find({
      companyId: req.tenantId,
      userId: req.user._id,
    }).distinct('_id');
  }

  return {
    baseFilter,
    currency,
    timezone,
    preset,
    dateMatch,
    allowedBranchIds,
    allowedWarehouseIds,
    scopedAgentId,
    scopedCustomerIds,
  };
}

function buildShipmentMatch(ctx, query = {}) {
  const match = { ...ctx.baseFilter };
  if (Object.keys(ctx.dateMatch).length > 0) match.createdAt = ctx.dateMatch;

  if (ctx.allowedBranchIds) {
    match.$or = [
      { originBranchId: { $in: ctx.allowedBranchIds } },
      { destinationBranchId: { $in: ctx.allowedBranchIds } },
    ];
  } else if (query.branchId) {
    const bId = new mongoose.Types.ObjectId(query.branchId);
    match.$or = [{ originBranchId: bId }, { destinationBranchId: bId }];
  }

  if (ctx.allowedWarehouseIds) {
    match.currentWarehouseId = { $in: ctx.allowedWarehouseIds };
  } else if (query.warehouseId) {
    match.currentWarehouseId = new mongoose.Types.ObjectId(query.warehouseId);
  }

  if (ctx.scopedAgentId) {
    match.assignedAgentId = ctx.scopedAgentId;
  } else if (query.deliveryAgentId) {
    match.assignedAgentId = new mongoose.Types.ObjectId(query.deliveryAgentId);
  }

  if (ctx.scopedCustomerIds) {
    match.customerId = { $in: ctx.scopedCustomerIds };
  }

  if (query.status) match.status = query.status;
  return match;
}

export async function getShipmentAnalytics(req, query = {}) {
  const ctx = await buildScopedAnalyticsContext(req, query);
  const match = buildShipmentMatch(ctx, query);

  const [totalsAgg, statusDist, dailyVol, monthlyTrend, durationAgg] = await Promise.all([
    Shipment.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalShipments: { $sum: 1 },
          deliveredCount: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
          failedCount: { $sum: { $cond: [{ $eq: ['$status', 'Failed'] }, 1, 0] } },
        },
      },
    ]),
    Shipment.aggregate([
      { $match: match },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    Shipment.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: ctx.timezone } },
          count: { $sum: 1 },
          delivered: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Shipment.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: ctx.timezone } },
          count: { $sum: 1 },
          delivered: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Shipment.aggregate([
      { $match: { ...match, status: 'Delivered', deliveredAt: { $ne: null } } },
      {
        $project: {
          durationHours: {
            $divide: [{ $subtract: ['$deliveredAt', '$createdAt'] }, 1000 * 60 * 60],
          },
        },
      },
      { $group: { _id: null, avgHours: { $avg: '$durationHours' } } },
    ]),
  ]);

  const t = totalsAgg[0] || { totalShipments: 0, deliveredCount: 0, failedCount: 0 };
  const deliveredPercent =
    t.totalShipments > 0 ? Math.round((t.deliveredCount / t.totalShipments) * 100) : 0;
  const failedPercent =
    t.totalShipments > 0 ? Math.round((t.failedCount / t.totalShipments) * 100) : 0;
  const avgDeliveryHours = roundMoney(durationAgg[0]?.avgHours || 0);

  return {
    filters: { preset: ctx.preset, timezone: ctx.timezone },
    summary: {
      totalShipments: t.totalShipments,
      deliveredCount: t.deliveredCount,
      failedCount: t.failedCount,
      deliveredPercent,
      failedPercent,
      avgDeliveryHours,
    },
    statusDistribution: statusDist.map((s) => ({ status: s._id, count: s.count })),
    dailyVolume: dailyVol.map((d) => ({ date: d._id, count: d.count, delivered: d.delivered })),
    monthlyTrends: monthlyTrend.map((m) => ({ month: m._id, count: m.count, delivered: m.delivered })),
  };
}

export async function getDeliveryAnalytics(req, query = {}) {
  const ctx = await buildScopedAnalyticsContext(req, query);
  const match = buildShipmentMatch(ctx, query);

  const tripMatch = { ...ctx.baseFilter };
  if (Object.keys(ctx.dateMatch).length > 0) tripMatch.createdAt = ctx.dateMatch;
  if (ctx.allowedBranchIds) tripMatch.branchId = { $in: ctx.allowedBranchIds };
  else if (query.branchId) tripMatch.branchId = new mongoose.Types.ObjectId(query.branchId);

  const [deliveryAgg, failureReasons, agentPerf, branchPerf, tripStats] = await Promise.all([
    Shipment.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          delivered: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ['$status', 'Failed'] }, 1, 0] } },
          returned: { $sum: { $cond: [{ $eq: ['$status', 'Returned'] }, 1, 0] } },
        },
      },
    ]),
    Shipment.aggregate([
      { $match: { ...match, status: 'Failed', failureReason: { $ne: '' } } },
      { $group: { _id: '$failureReason', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    DeliveryAgent.find({
      ...ctx.baseFilter,
      ...(ctx.allowedBranchIds ? { branchId: { $in: ctx.allowedBranchIds } } : {}),
      ...(ctx.scopedAgentId ? { _id: ctx.scopedAgentId } : {}),
    })
      .populate('userId', 'name')
      .select('employeeCode availabilityStatus metrics')
      .sort({ 'metrics.successfulDeliveries': -1 })
      .limit(10),
    Shipment.aggregate([
      { $match: { ...match, originBranchId: { $ne: null } } },
      {
        $group: {
          _id: '$originBranchId',
          total: { $sum: 1 },
          delivered: { $sum: { $cond: [{ $eq: ['$status', 'Delivered'] }, 1, 0] } },
        },
      },
      {
        $lookup: {
          from: 'branches',
          localField: '_id',
          foreignField: '_id',
          as: 'branch',
        },
      },
      { $unwind: { path: '$branch', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          branchName: { $ifNull: ['$branch.name', 'Branch'] },
          total: 1,
          delivered: 1,
        },
      },
      { $sort: { total: -1 } },
      { $limit: 10 },
    ]),
    DeliveryTrip.aggregate([
      { $match: tripMatch },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const d = deliveryAgg[0] || { delivered: 0, failed: 0, returned: 0 };
  const attempted = d.delivered + d.failed;
  const successRate = attempted > 0 ? Math.round((d.delivered / attempted) * 100) : 0;

  return {
    summary: {
      delivered: d.delivered,
      failed: d.failed,
      returned: d.returned,
      successRate,
    },
    failureReasons: failureReasons.map((f) => ({ reason: f._id, count: f.count })),
    agentPerformance: agentPerf.map((a) => ({
      _id: a._id,
      name: a.userId?.name || a.employeeCode,
      employeeCode: a.employeeCode,
      availabilityStatus: a.availabilityStatus,
      totalDeliveries: a.metrics?.totalDeliveries || 0,
      successfulDeliveries: a.metrics?.successfulDeliveries || 0,
      failedDeliveries: a.metrics?.failedDeliveries || 0,
    })),
    branchPerformance: branchPerf,
    tripStats: tripStats.map((t) => ({ status: t._id, count: t.count })),
  };
}

export async function getWarehouseAnalytics(req, query = {}) {
  const ctx = await buildScopedAnalyticsContext(req, query);
  const invMatch = { ...ctx.baseFilter };
  if (ctx.allowedWarehouseIds) invMatch.warehouseId = { $in: ctx.allowedWarehouseIds };
  else if (query.warehouseId) invMatch.warehouseId = new mongoose.Types.ObjectId(query.warehouseId);

  const txnMatch = { ...invMatch };
  if (Object.keys(ctx.dateMatch).length > 0) txnMatch.createdAt = ctx.dateMatch;

  const [stockAgg, lowStockItems, movementTrends, warehouses] = await Promise.all([
    Inventory.aggregate([
      { $match: invMatch },
      {
        $project: {
          quantityOnHand: 1,
          reservedQuantity: 1,
          damagedQuantity: 1,
          minStockLevel: 1,
          availableQuantity: {
            $max: [0, { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] }],
          },
        },
      },
      {
        $group: {
          _id: null,
          totalSkus: { $sum: 1 },
          totalOnHand: { $sum: '$quantityOnHand' },
          totalReserved: { $sum: '$reservedQuantity' },
          totalDamaged: { $sum: '$damagedQuantity' },
          totalAvailable: { $sum: '$availableQuantity' },
          lowStockCount: {
            $sum: { $cond: [{ $lte: ['$availableQuantity', '$minStockLevel'] }, 1, 0] },
          },
        },
      },
    ]),
    Inventory.find({
      ...invMatch,
      $expr: {
        $lte: [
          { $subtract: ['$quantityOnHand', { $add: ['$reservedQuantity', '$damagedQuantity'] }] },
          '$minStockLevel',
        ],
      },
    })
      .populate('warehouseId', 'name code')
      .select('sku name quantityOnHand reservedQuantity damagedQuantity minStockLevel unit warehouseId')
      .limit(10),
    InventoryTransaction.aggregate([
      { $match: txnMatch },
      {
        $group: {
          _id: '$transactionType',
          count: { $sum: 1 },
          totalQuantity: { $sum: '$quantity' },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Warehouse.find({
      ...ctx.baseFilter,
      ...(ctx.allowedWarehouseIds ? { _id: { $in: ctx.allowedWarehouseIds } } : {}),
    }).select('name code totalCapacityUnits usedCapacityUnits status'),
  ]);

  return {
    stockOverview: stockAgg[0] || {
      totalSkus: 0,
      totalOnHand: 0,
      totalReserved: 0,
      totalDamaged: 0,
      totalAvailable: 0,
      lowStockCount: 0,
    },
    lowStockItems: lowStockItems.map((i) => i.toJSON()),
    movementTrends: movementTrends.map((m) => ({
      transactionType: m._id,
      count: m.count,
      totalQuantity: m.totalQuantity,
    })),
    warehouseUtilization: warehouses.map((w) => ({
      _id: w._id,
      name: w.name,
      code: w.code,
      totalCapacityUnits: w.totalCapacityUnits,
      usedCapacityUnits: w.usedCapacityUnits,
      utilizationPercent:
        w.totalCapacityUnits > 0
          ? Math.min(100, Math.round((w.usedCapacityUnits / w.totalCapacityUnits) * 100))
          : 0,
    })),
  };
}

export async function getFinancialAnalytics(req, query = {}) {
  const ctx = await buildScopedAnalyticsContext(req, query);
  const payMatch = { ...ctx.baseFilter };
  if (Object.keys(ctx.dateMatch).length > 0) payMatch.createdAt = ctx.dateMatch;
  if (ctx.scopedCustomerIds) payMatch.customerId = { $in: ctx.scopedCustomerIds };

  const [codTrends, paymentTrends, settlements, invoices, refunds] = await Promise.all([
    Payment.aggregate([
      { $match: { ...payMatch, 'cod.isCod': true } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: ctx.timezone } },
          amount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate([
      { $match: payMatch },
      {
        $group: {
          _id: '$paymentStatus',
          amount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
    Settlement.aggregate([
      { $match: ctx.baseFilter },
      {
        $group: {
          _id: '$status',
          netPayable: { $sum: '$netPayableAmount' },
          count: { $sum: 1 },
        },
      },
    ]),
    Invoice.aggregate([
      { $match: { ...ctx.baseFilter, status: { $in: ['Issued', 'Partially Paid', 'Overdue'] } } },
      {
        $group: {
          _id: null,
          outstandingTotal: { $sum: '$outstandingBalance' },
          count: { $sum: 1 },
        },
      },
    ]),
    RefundDispute.aggregate([
      { $match: { ...ctx.baseFilter, recordType: 'refund' } },
      {
        $group: {
          _id: '$status',
          amount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  return {
    currency: ctx.currency,
    codTrends: codTrends.map((c) => ({ date: c._id, amount: roundMoney(c.amount), count: c.count })),
    paymentStatusSummary: paymentTrends.map((p) => ({
      status: p._id,
      amount: roundMoney(p.amount),
      count: p.count,
    })),
    settlementSummary: settlements.map((s) => ({
      status: s._id,
      netPayable: roundMoney(s.netPayable),
      count: s.count,
    })),
    outstandingInvoices: {
      total: roundMoney(invoices[0]?.outstandingTotal || 0),
      count: invoices[0]?.count || 0,
    },
    refundSummary: refunds.map((r) => ({
      status: r._id,
      amount: roundMoney(r.amount),
      count: r.count,
    })),
  };
}

export async function getFleetAnalytics(req, query = {}) {
  const ctx = await buildScopedAnalyticsContext(req, query);
  const vehFilter = { ...ctx.baseFilter };
  if (ctx.allowedBranchIds) vehFilter.branchId = { $in: ctx.allowedBranchIds };
  else if (query.branchId) vehFilter.branchId = new mongoose.Types.ObjectId(query.branchId);

  const [vehicles, activeTrips, agentWorkload] = await Promise.all([
    Vehicle.find(vehFilter).select('registrationNumber type status capacityKg maintenanceRecords'),
    DeliveryTrip.countDocuments({
      ...vehFilter,
      status: { $in: ACTIVE_TRIP_STATUSES },
    }),
    DeliveryAgent.find(vehFilter)
      .populate('userId', 'name')
      .select('employeeCode availabilityStatus metrics')
      .limit(15),
  ]);

  const statusCounts = {};
  let maintenanceRecordsCount = 0;
  let maintenanceTotalCost = 0;
  for (const v of vehicles) {
    statusCounts[v.status] = (statusCounts[v.status] || 0) + 1;
    maintenanceRecordsCount += (v.maintenanceRecords || []).length;
    maintenanceTotalCost = roundMoney(
      maintenanceTotalCost +
        (v.maintenanceRecords || []).reduce((sum, r) => sum + Number(r.cost || 0), 0)
    );
  }

  return {
    currency: ctx.currency,
    totalVehicles: vehicles.length,
    activeTrips,
    vehicleStatusBreakdown: Object.entries(statusCounts).map(([status, count]) => ({
      status,
      count,
    })),
    maintenanceOverview: {
      recordsCount: maintenanceRecordsCount,
      totalCost: maintenanceTotalCost,
    },
    agentWorkload: agentWorkload.map((a) => ({
      _id: a._id,
      name: a.userId?.name || a.employeeCode,
      availabilityStatus: a.availabilityStatus,
      totalDeliveries: a.metrics?.totalDeliveries || 0,
    })),
  };
}
