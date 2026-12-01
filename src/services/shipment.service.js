import { Shipment } from '../models/Shipment.model.js';
import { ShipmentEvent } from '../models/ShipmentEvent.model.js';
import { Company } from '../models/Company.model.js';
import { Customer } from '../models/Customer.model.js';
import { Branch } from '../models/Branch.model.js';
import { Warehouse } from '../models/Warehouse.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { Vehicle } from '../models/Vehicle.model.js';
import { AppError } from '../utils/AppError.js';
import { ROLES } from '../constants/roles.js';
import {
  TERMINAL_SHIPMENT_STATUSES,
  canRoleTransitionTo,
  isValidStatusTransition,
} from '../constants/shipmentStatuses.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  assertWarehouseAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { generateUniqueTrackingNumber } from '../utils/trackingNumber.js';
import { runInTransaction } from '../utils/transaction.js';
import { recordActivity } from './activityLog.service.js';
import { assertUsageLimit } from './subscription.service.js';
import {
  commitReservedInventoryOnDelivery,
  emitPostCommitInventoryUpdates,
  releaseInventoryForShipment,
  reserveInventoryForShipment,
} from './inventory.service.js';
import { emitToCompany, emitToShipment, emitToTracking } from './realtime.service.js';
import { notifyCompanyRoles, notifyUsers } from './notification.service.js';

const SERVICE_MULTIPLIERS = {
  standard: 1,
  express: 1.5,
  same_day: 2,
};

async function validateTenantReferences(companyId, refs) {
  const { customerId, originBranchId, destinationBranchId, currentWarehouseId, assignedAgentId, assignedVehicleId } = refs;

  if (customerId) {
    const customer = await Customer.findOne({ _id: customerId, companyId });
    if (!customer) {
      throw new AppError('Customer not found in this company', 404, [], 'INVALID_CUSTOMER');
    }
  }

  for (const branchId of [originBranchId, destinationBranchId].filter(Boolean)) {
    const branch = await Branch.findOne({ _id: branchId, companyId });
    if (!branch) {
      throw new AppError('Branch not found in this company', 404, [], 'INVALID_BRANCH');
    }
  }

  if (currentWarehouseId) {
    const warehouse = await Warehouse.findOne({ _id: currentWarehouseId, companyId });
    if (!warehouse) {
      throw new AppError('Warehouse not found in this company', 404, [], 'INVALID_WAREHOUSE');
    }
  }

  if (assignedAgentId) {
    const agent = await DeliveryAgent.findOne({ _id: assignedAgentId, companyId, isActive: true });
    if (!agent) {
      throw new AppError('Delivery agent not found or inactive in this company', 404, [], 'INVALID_AGENT');
    }
  }

  if (assignedVehicleId) {
    const vehicle = await Vehicle.findOne({ _id: assignedVehicleId, companyId });
    if (!vehicle) {
      throw new AppError('Vehicle not found in this company', 404, [], 'INVALID_VEHICLE');
    }
    if (!vehicle.isActive || vehicle.status === 'maintenance' || vehicle.status === 'inactive') {
      throw new AppError(
        'Cannot assign an unavailable or maintenance vehicle to a shipment',
        409,
        [],
        'VEHICLE_UNAVAILABLE'
      );
    }
  }
}

async function resolveAgentIdForUser(companyId, userId) {
  const agent = await DeliveryAgent.findOne({ companyId, userId }).select('_id');
  return agent?._id || null;
}

function extractId(val) {
  if (!val) return null;
  return String(val._id || val);
}

export async function assertShipmentScope(shipment, req) {
  assertTenantAccess(shipment.companyId, req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    const allowed = (req.user.assignedBranchIds || []).map(String);
    const originId = extractId(shipment.originBranchId);
    const destId = extractId(shipment.destinationBranchId);
    const hasOrigin = originId && allowed.includes(originId);
    const hasDest = destId && allowed.includes(destId);
    if (!hasOrigin && !hasDest) {
      throw new AppError('Access denied for this branch shipment', 403, [], 'BRANCH_SCOPE_DENIED');
    }
  }

  if (req.user.role === ROLES.WAREHOUSE_MANAGER) {
    const warehouseId = extractId(shipment.currentWarehouseId);
    if (!warehouseId) {
      throw new AppError('Access denied for this warehouse shipment', 403, [], 'WAREHOUSE_SCOPE_DENIED');
    }
    assertWarehouseAccess(warehouseId, req);
  }

  if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agentId = await resolveAgentIdForUser(shipment.companyId, req.user._id);
    const assignedId = extractId(shipment.assignedAgentId);
    if (!agentId || assignedId !== String(agentId)) {
      throw new AppError('Access denied for unassigned shipment', 403, [], 'AGENT_SCOPE_DENIED');
    }
  }

  if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: shipment.companyId,
      userId: req.user._id,
    }).distinct('_id');
    const isOwner =
      String(shipment.createdByUserId) === String(req.user._id) ||
      ownCustomerIds.map(String).includes(String(shipment.customerId));
    if (!isOwner) {
      throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
    }
  }
}

function computePricing(company, payload) {
  const settings = company?.settings || {};
  const baseFee = Number(settings.defaultBaseFee ?? 60);
  const perKg = Number(settings.defaultPerKgFee ?? 20);
  const codPercent = Number(settings.codFeePercent ?? 1);
  const multiplier = SERVICE_MULTIPLIERS[payload.serviceType] || 1;

  const weightKg = Number(payload.parcel?.weightKg || 1);
  const computedDeliveryFee = Math.round((baseFee + weightKg * perKg) * multiplier);
  const deliveryFee =
    payload.pricing?.deliveryFee !== undefined ? Number(payload.pricing.deliveryFee) : computedDeliveryFee;
  const codAmount = payload.paymentMode === 'cod' ? Number(payload.pricing?.codAmount ?? 0) : 0;
  const codFee = codAmount > 0 ? Math.round((codAmount * codPercent) / 100) : 0;
  const discount = Number(payload.pricing?.discount ?? 0);
  const totalPayable = Math.max(0, deliveryFee + codAmount + codFee - discount);

  return {
    currency: company?.currency || 'BDT',
    deliveryFee,
    codAmount,
    codFee,
    discount,
    totalPayable,
  };
}

export async function listShipments(req, query = {}) {
  const { page, limit, skip, sort } = parsePagination(
    query,
    ['createdAt', 'status', 'trackingNumber'],
    'createdAt'
  );

  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    const branchIds = req.user.assignedBranchIds || [];
    filter.$or = [{ originBranchId: { $in: branchIds } }, { destinationBranchId: { $in: branchIds } }];
  } else if (req.user.role === ROLES.WAREHOUSE_MANAGER) {
    filter.currentWarehouseId = { $in: req.user.assignedWarehouseIds || [] };
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agentId = await resolveAgentIdForUser(req.tenantId, req.user._id);
    filter.assignedAgentId = agentId || null;
  } else if (req.user.role === ROLES.BUSINESS_CUSTOMER) {
    const ownCustomerIds = await Customer.find({
      companyId: req.tenantId,
      userId: req.user._id,
    }).distinct('_id');
    filter.$or = [
      { createdByUserId: req.user._id },
      { customerId: { $in: ownCustomerIds } },
    ];
  }

  if (query.status) filter.status = query.status;
  if (query.serviceType) filter.serviceType = query.serviceType;
  if (query.paymentMode) filter.paymentMode = query.paymentMode;
  if (query.warehouseId) filter.currentWarehouseId = query.warehouseId;
  if (query.assignedAgentId) filter.assignedAgentId = query.assignedAgentId;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.branchId) {
    filter.$and = [
      ...(filter.$and || []),
      { $or: [{ originBranchId: query.branchId }, { destinationBranchId: query.branchId }] },
    ];
  }

  if (query.dateFrom || query.dateTo) {
    filter.createdAt = {};
    if (query.dateFrom) filter.createdAt.$gte = new Date(query.dateFrom);
    if (query.dateTo) filter.createdAt.$lte = new Date(query.dateTo);
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { trackingNumber: searchRegex },
          { 'sender.name': searchRegex },
          { 'sender.phone': searchRegex },
          { 'recipient.name': searchRegex },
          { 'recipient.phone': searchRegex },
        ],
      },
    ];
  }

  const [shipments, total] = await Promise.all([
    Shipment.find(filter)
      .populate('customerId', 'name customerCode customerType phone')
      .populate('originBranchId', 'name code')
      .populate('destinationBranchId', 'name code')
      .populate('currentWarehouseId', 'name code')
      .populate({
        path: 'assignedAgentId',
        select: 'employeeCode phone userId',
        populate: { path: 'userId', select: 'name phone' },
      })
      .populate('assignedVehicleId', 'registrationNumber type makeModel')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Shipment.countDocuments(filter),
  ]);

  return {
    shipments: shipments.map((s) => s.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getShipmentById(shipmentId, req) {
  const shipment = await Shipment.findById(shipmentId)
    .populate('customerId', 'name customerCode customerType phone email')
    .populate('originBranchId', 'name code address.city')
    .populate('destinationBranchId', 'name code address.city')
    .populate('currentWarehouseId', 'name code address.city')
    .populate({
      path: 'assignedAgentId',
      select: 'employeeCode phone availabilityStatus userId',
      populate: { path: 'userId', select: 'name email phone' },
    })
    .populate('assignedVehicleId', 'registrationNumber type makeModel status');

  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }

  await assertShipmentScope(shipment, req);

  const events = await ShipmentEvent.find({
    companyId: shipment.companyId,
    shipmentId: shipment._id,
  })
    .populate('actorUserId', 'name role')
    .sort({ createdAt: -1 });

  return {
    shipment: shipment.toJSON(),
    events: events.map((e) => e.toJSON()),
  };
}

export async function createShipment(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required', 400, [], 'TENANT_REQUIRED');
  }

  await assertUsageLimit(companyId, 'monthlyShipments');

  const company = await Company.findById(companyId);
  if (!company) {
    throw new AppError('Company not found', 404, [], 'NOT_FOUND');
  }

  await validateTenantReferences(companyId, payload);

  if (req.user.role === ROLES.BRANCH_MANAGER && payload.originBranchId) {
    assertBranchAccess(payload.originBranchId, req);
  }

  const trackingNumber = await generateUniqueTrackingNumber(company.code || 'TF');
  const pricing = computePricing(company, payload);
  const originLabel =
    payload.sender?.address?.city || payload.sender?.address?.area || 'Origin Hub';

  const requestedInventoryItems = Array.isArray(payload.inventoryItems)
    ? payload.inventoryItems
    : [];
  const isWarehouseFulfillment =
    payload.fulfillmentType === 'warehouse_fulfillment' || requestedInventoryItems.length > 0;

  if (isWarehouseFulfillment && requestedInventoryItems.length > 0 && !payload.currentWarehouseId) {
    throw new AppError(
      'currentWarehouseId is required when reserving inventory for a shipment',
      400,
      [],
      'WAREHOUSE_REQUIRED'
    );
  }

  let reservedEntries = [];

  const createdId = await runInTransaction(async (session) => {
    const createOpts = session ? { session } : {};
    const shipmentPayload = { ...payload };
    delete shipmentPayload.inventoryItems;

    const [shipment] = await Shipment.create(
      [
        {
          ...shipmentPayload,
          fulfillmentType: isWarehouseFulfillment ? 'warehouse_fulfillment' : 'courier',
          companyId,
          trackingNumber,
          createdByUserId: req.user._id,
          status: 'Pending',
          pricing,
          lastKnownLocation: {
            label: originLabel,
            updatedAt: new Date(),
            isSimulated: false,
          },
        },
      ],
      createOpts
    );

    if (isWarehouseFulfillment && requestedInventoryItems.length > 0) {
      reservedEntries = await reserveInventoryForShipment({
        companyId,
        warehouseId: payload.currentWarehouseId,
        items: requestedInventoryItems,
        shipment,
        actorUserId: req.user._id,
        session,
      });
      shipment.inventoryItems = reservedEntries.map((entry) => ({
        inventoryId: entry.inventoryId,
        warehouseId: entry.warehouseId,
        sku: entry.sku,
        name: entry.name,
        quantity: entry.quantity,
        reservationStatus: 'reserved',
      }));
      shipment.inventoryReserved = true;
      await shipment.save(createOpts);
    }

    await ShipmentEvent.create(
      [
        {
          companyId,
          shipmentId: shipment._id,
          trackingNumber,
          previousStatus: null,
          status: 'Pending',
          title: 'Shipment created',
          description: `Shipment booked (${payload.serviceType})`,
          locationLabel: originLabel,
          actorUserId: req.user._id,
          branchId: payload.originBranchId || null,
          warehouseId: payload.currentWarehouseId || null,
        },
      ],
      createOpts
    );

    await recordActivity(
      {
        companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'shipment.create',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        req,
        metadata: { trackingNumber, status: 'Pending' },
      },
      session
    );

    return shipment._id;
  });

  if (reservedEntries.length > 0) {
    await emitPostCommitInventoryUpdates(companyId, reservedEntries, req.user._id);
  }

  return getShipmentById(createdId, req);
}

export async function updateShipment(shipmentId, updates, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }

  await assertShipmentScope(shipment, req);

  if (TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) {
    throw new AppError(
      `Cannot modify shipment once it is ${shipment.status}`,
      409,
      [],
      'SHIPMENT_TERMINAL_STATE'
    );
  }

  await validateTenantReferences(shipment.companyId, updates);

  if (updates.sender) {
    shipment.sender = {
      ...(shipment.sender?.toObject?.() || shipment.sender),
      ...updates.sender,
    };
  }
  if (updates.recipient) {
    shipment.recipient = {
      ...(shipment.recipient?.toObject?.() || shipment.recipient),
      ...updates.recipient,
    };
  }
  if (updates.parcel) {
    shipment.parcel = {
      ...(shipment.parcel?.toObject?.() || shipment.parcel),
      ...updates.parcel,
    };
  }
  if (updates.pricing) {
    const nextPricing = {
      ...(shipment.pricing?.toObject?.() || shipment.pricing),
      ...updates.pricing,
    };
    nextPricing.totalPayable = Math.max(
      0,
      Number(nextPricing.deliveryFee || 0) +
        Number(nextPricing.codAmount || 0) +
        Number(nextPricing.codFee || 0) -
        Number(nextPricing.discount || 0)
    );
    shipment.pricing = nextPricing;
  }

  const directFields = [
    'originBranchId',
    'destinationBranchId',
    'serviceType',
    'paymentMode',
    'estimatedDeliveryAt',
    'notes',
  ];
  for (const field of directFields) {
    if (updates[field] !== undefined) {
      shipment[field] = updates[field];
    }
  }

  await shipment.save();

  await recordActivity({
    companyId: shipment.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'shipment.update',
    resourceType: 'Shipment',
    resourceId: shipment._id,
    req,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return getShipmentById(shipment._id, req);
}

export async function assignShipment(shipmentId, assignments, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }

  await assertShipmentScope(shipment, req);

  if (TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) {
    throw new AppError(
      `Cannot reassign shipment in ${shipment.status} state`,
      409,
      [],
      'SHIPMENT_TERMINAL_STATE'
    );
  }

  await validateTenantReferences(shipment.companyId, assignments);

  for (const field of [
    'originBranchId',
    'destinationBranchId',
    'currentWarehouseId',
    'assignedAgentId',
    'assignedVehicleId',
  ]) {
    if (assignments[field] !== undefined) {
      shipment[field] = assignments[field];
    }
  }

  await shipment.save();

  await recordActivity({
    companyId: shipment.companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'shipment.assign',
    resourceType: 'Shipment',
    resourceId: shipment._id,
    req,
    metadata: assignments,
  });

  const assignPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    assignedAgentId: shipment.assignedAgentId ? String(shipment.assignedAgentId) : null,
    assignedVehicleId: shipment.assignedVehicleId ? String(shipment.assignedVehicleId) : null,
    currentWarehouseId: shipment.currentWarehouseId ? String(shipment.currentWarehouseId) : null,
    updatedAt: new Date().toISOString(),
  };

  emitToCompany(shipment.companyId, 'shipment:assigned', assignPayload);
  emitToShipment(shipment._id, 'shipment:assigned', assignPayload);

  if (assignments.assignedAgentId) {
    const agent = await DeliveryAgent.findById(assignments.assignedAgentId).select('userId availabilityStatus');
    if (agent) {
      emitToCompany(shipment.companyId, 'delivery:agent_updated', {
        agentId: String(agent._id),
        userId: String(agent.userId),
        availabilityStatus: agent.availabilityStatus,
        assignedShipmentId: String(shipment._id),
      });

      await notifyUsers({
        companyId: shipment.companyId,
        userIds: [agent.userId],
        type: 'delivery_assigned',
        title: `New shipment assigned: ${shipment.trackingNumber}`,
        message: `You have been assigned to shipment ${shipment.trackingNumber} (${shipment.recipient?.address?.city || 'Destination'}).`,
        severity: 'info',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        dedupKey: `delivery_assigned:${shipment._id}:${agent._id}`,
        metadata: { trackingNumber: shipment.trackingNumber },
      });
    }
  }

  return getShipmentById(shipment._id, req);
}

export async function reserveShipmentInventory(shipmentId, payload, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }

  await assertShipmentScope(shipment, req);

  if (TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) {
    throw new AppError(
      `Cannot reserve inventory for a ${shipment.status} shipment`,
      409,
      [],
      'SHIPMENT_TERMINAL_STATE'
    );
  }

  if (shipment.inventoryReserved) {
    throw new AppError(
      'Inventory has already been reserved for this shipment',
      409,
      [],
      'DUPLICATE_RESERVATION'
    );
  }

  const warehouseId = payload.warehouseId || shipment.currentWarehouseId;
  if (!warehouseId) {
    throw new AppError(
      'Warehouse ID is required to reserve inventory',
      400,
      [],
      'WAREHOUSE_REQUIRED'
    );
  }

  await validateTenantReferences(shipment.companyId, { currentWarehouseId: warehouseId });

  let reservedEntries = [];
  await runInTransaction(async (session) => {
    reservedEntries = await reserveInventoryForShipment({
      companyId: shipment.companyId,
      warehouseId,
      items: payload.items,
      shipment,
      actorUserId: req.user._id,
      session,
    });

    shipment.fulfillmentType = 'warehouse_fulfillment';
    shipment.currentWarehouseId = warehouseId;
    shipment.inventoryReserved = true;
    shipment.inventoryItems = reservedEntries.map((entry) => ({
      inventoryId: entry.inventoryId,
      warehouseId: entry.warehouseId,
      sku: entry.sku,
      name: entry.name,
      quantity: entry.quantity,
      reservationStatus: 'reserved',
    }));

    await shipment.save(session ? { session } : {});

    await recordActivity(
      {
        companyId: shipment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'shipment.reserve_inventory',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        req,
        metadata: {
          trackingNumber: shipment.trackingNumber,
          warehouseId: String(warehouseId),
          itemCount: reservedEntries.length,
        },
      },
      session
    );
  });

  await emitPostCommitInventoryUpdates(shipment.companyId, reservedEntries, req.user._id);
  return getShipmentById(shipment._id, req);
}

export async function updateShipmentStatus(shipmentId, payload, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }

  await assertShipmentScope(shipment, req);

  const previousStatus = shipment.status;
  const nextStatus = payload.status;

  if (TERMINAL_SHIPMENT_STATUSES.includes(previousStatus)) {
    throw new AppError(
      `Cannot change status of a ${previousStatus} shipment`,
      409,
      [],
      'SHIPMENT_TERMINAL_STATE'
    );
  }

  if (!isValidStatusTransition(previousStatus, nextStatus)) {
    throw new AppError(
      `Invalid status transition from '${previousStatus}' to '${nextStatus}'`,
      400,
      [],
      'INVALID_STATUS_TRANSITION'
    );
  }

  if (!canRoleTransitionTo(req.user.role, nextStatus)) {
    throw new AppError(
      `Role '${req.user.role}' is not authorized to transition shipment to '${nextStatus}'`,
      403,
      [],
      'FORBIDDEN_STATUS_TRANSITION'
    );
  }

  if (
    req.user.role === ROLES.BUSINESS_CUSTOMER &&
    nextStatus === 'Cancelled' &&
    !['Pending', 'Confirmed'].includes(previousStatus)
  ) {
    throw new AppError(
      'Customers can only cancel shipments in Pending or Confirmed status',
      403,
      [],
      'CANCEL_NOT_ALLOWED'
    );
  }

  await validateTenantReferences(shipment.companyId, {
    originBranchId: payload.branchId,
    currentWarehouseId: payload.warehouseId,
  });

  const locationLabel =
    payload.locationLabel ||
    shipment.lastKnownLocation?.label ||
    shipment.recipient?.address?.city ||
    'Operations Hub';

  let postCommitInventoryEntries = [];

  await runInTransaction(async (session) => {
    shipment.status = nextStatus;
    if (nextStatus === 'Delivered') {
      shipment.deliveredAt = new Date();
    }
    if (nextStatus === 'Failed' && payload.failureReason) {
      shipment.failureReason = payload.failureReason;
    }
    if (payload.warehouseId) {
      shipment.currentWarehouseId = payload.warehouseId;
    }
    shipment.lastKnownLocation = {
      ...(shipment.lastKnownLocation || {}),
      label: locationLabel,
      updatedAt: new Date(),
    };

    if (
      shipment.inventoryReserved &&
      ['Cancelled', 'Returned'].includes(nextStatus)
    ) {
      postCommitInventoryEntries = await releaseInventoryForShipment({
        companyId: shipment.companyId,
        shipment,
        actorUserId: req.user._id,
        reason: `Shipment ${nextStatus}`,
        session,
      });
      shipment.inventoryReserved = false;
    } else if (shipment.inventoryReserved && nextStatus === 'Delivered') {
      postCommitInventoryEntries = await commitReservedInventoryOnDelivery({
        companyId: shipment.companyId,
        shipment,
        actorUserId: req.user._id,
        session,
      });
      shipment.inventoryReserved = false;
    }

    await shipment.save(session ? { session } : {});

    await ShipmentEvent.create(
      [
        {
          companyId: shipment.companyId,
          shipmentId: shipment._id,
          trackingNumber: shipment.trackingNumber,
          previousStatus,
          status: nextStatus,
          title: `Status updated to ${nextStatus}`,
          description: payload.description || payload.failureReason || '',
          locationLabel,
          actorUserId: req.user._id,
          branchId: payload.branchId || shipment.originBranchId || null,
          warehouseId: payload.warehouseId || shipment.currentWarehouseId || null,
        },
      ],
      session ? { session } : {}
    );

    await recordActivity(
      {
        companyId: shipment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'shipment.status_update',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        req,
        metadata: {
          trackingNumber: shipment.trackingNumber,
          previousStatus,
          nextStatus,
        },
      },
      session
    );
  });

  if (postCommitInventoryEntries.length > 0) {
    await emitPostCommitInventoryUpdates(
      shipment.companyId,
      postCommitInventoryEntries,
      req.user._id
    );
  }

  const statusPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    previousStatus,
    status: nextStatus,
    locationLabel,
    updatedAt: new Date().toISOString(),
  };

  emitToCompany(shipment.companyId, 'shipment:status_updated', statusPayload);
  emitToShipment(shipment._id, 'shipment:status_updated', statusPayload);
  emitToTracking(shipment.trackingNumber, 'shipment:status_updated', statusPayload);

  await notifyCompanyRoles({
    companyId: shipment.companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    branchId: shipment.originBranchId || shipment.destinationBranchId,
    excludeUserId: req.user._id,
    type: 'shipment_status',
    title: `Shipment ${shipment.trackingNumber}: ${nextStatus}`,
    message: `Status changed from ${previousStatus} to ${nextStatus} (${locationLabel}).`,
    severity: nextStatus === 'Failed' || nextStatus === 'Cancelled' ? 'warning' : 'info',
    resourceType: 'Shipment',
    resourceId: shipment._id,
    dedupKey: `shipment_status:${shipment._id}:${previousStatus}:${nextStatus}`,
    metadata: {
      trackingNumber: shipment.trackingNumber,
      previousStatus,
      nextStatus,
    },
  });

  return getShipmentById(shipment._id, req);
}
