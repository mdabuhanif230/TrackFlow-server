import mongoose from 'mongoose';
import { Shipment } from '../models/Shipment.model.js';
import { Customer } from '../models/Customer.model.js';
import { Branch } from '../models/Branch.model.js';
import { Warehouse } from '../models/Warehouse.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { Vehicle } from '../models/Vehicle.model.js';
import { Company } from '../models/Company.model.js';
import { User } from '../models/User.model.js';
import { ROLES } from '../constants/roles.js';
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
