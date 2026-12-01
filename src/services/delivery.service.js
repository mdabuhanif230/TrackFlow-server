import fs from 'node:fs/promises';
import path from 'node:path';
import { Shipment } from '../models/Shipment.model.js';
import { ShipmentEvent } from '../models/ShipmentEvent.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { Vehicle } from '../models/Vehicle.model.js';
import { DeliveryTrip, ACTIVE_TRIP_STATUSES } from '../models/DeliveryTrip.model.js';
import { DeliveryRoute } from '../models/DeliveryRoute.model.js';
import { ROLES } from '../constants/roles.js';
import {
  canRoleTransitionTo,
  isValidStatusTransition,
} from '../constants/shipmentStatuses.js';
import { AppError } from '../utils/AppError.js';
import { buildTenantFilter } from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { assertShipmentScope } from './shipment.service.js';
import {
  commitReservedInventoryOnDelivery,
  emitPostCommitInventoryUpdates,
  releaseInventoryForShipment,
} from './inventory.service.js';
import { recordActivity } from './activityLog.service.js';
import { emitToCompany, emitToShipment, emitToTracking } from './realtime.service.js';
import { notifyCompanyRoles } from './notification.service.js';

const POD_ROOT_DIR = path.resolve(process.cwd(), 'uploads', 'pod');

async function savePodPhoto(companyId, shipmentId, photoDataUrl) {
  if (!photoDataUrl) return null;

  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    photoDataUrl.trim()
  );
  if (!match) {
    throw new AppError(
      'Invalid POD photo format. Only PNG, JPEG, or WEBP base64 data URLs are supported',
      400,
      [],
      'INVALID_POD_PHOTO'
    );
  }

  const mimeType = match[1].toLowerCase();
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');

  if (buffer.length > 2 * 1024 * 1024) {
    throw new AppError('POD photo cannot exceed 2 MB', 400, [], 'POD_FILE_TOO_LARGE');
  }

  // Verify magic bytes match declared image MIME type
  const isPng =
    mimeType === 'image/png' &&
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpeg =
    (mimeType === 'image/jpeg' || mimeType === 'image/jpg') &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
  const isWebp =
    mimeType === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!isPng && !isJpeg && !isWebp) {
    throw new AppError(
      'Uploaded POD file content does not match declared PNG, JPEG, or WEBP signature',
      400,
      [],
      'INVALID_POD_SIGNATURE'
    );
  }

  const companyDir = path.resolve(POD_ROOT_DIR, path.basename(String(companyId)));
  if (!companyDir.startsWith(POD_ROOT_DIR + path.sep)) {
    throw new AppError('Invalid POD storage path', 400, [], 'INVALID_STORAGE_PATH');
  }
  await fs.mkdir(companyDir, { recursive: true });
  const fileName = `${path.basename(String(shipmentId))}_${Date.now()}.${ext}`;
  await fs.writeFile(path.join(companyDir, fileName), buffer);

  return { fileName, mimeType };
}

async function updateRouteStopForShipment(companyId, shipmentId, stopStatus, notes = '', session = null) {
  const opts = session ? { session } : {};
  const route = await DeliveryRoute.findOne(
    { companyId, 'stops.shipmentId': shipmentId },
    null,
    opts
  );
  if (!route) return;

  let changed = false;
  for (const stop of route.stops) {
    if (stop.shipmentId && String(stop.shipmentId) === String(shipmentId)) {
      stop.status = stopStatus;
      if (notes) stop.notes = notes;
      stop.completedAt = new Date();
      changed = true;
    }
  }
  if (changed) {
    await route.save(opts);
  }
}

export async function listDeliveries(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt', 'status'], 'createdAt');
  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    const branchIds = req.user.assignedBranchIds || [];
    filter.$or = [{ originBranchId: { $in: branchIds } }, { destinationBranchId: { $in: branchIds } }];
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await DeliveryAgent.findOne({
      companyId: req.tenantId,
      userId: req.user._id,
    }).select('_id');
    filter.assignedAgentId = agent?._id || null;
  }

  if (query.status) {
    filter.status = query.status;
  }
  if (query.branchId) {
    filter.$and = [
      ...(filter.$and || []),
      { $or: [{ originBranchId: query.branchId }, { destinationBranchId: query.branchId }] },
    ];
  }

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { trackingNumber: searchRegex },
          { 'recipient.name': searchRegex },
          { 'recipient.address.city': searchRegex },
        ],
      },
    ];
  }

  const [deliveries, total] = await Promise.all([
    Shipment.find(filter)
      .populate('originBranchId', 'name code')
      .populate('destinationBranchId', 'name code')
      .populate({
        path: 'assignedAgentId',
        select: 'employeeCode availabilityStatus userId',
        populate: { path: 'userId', select: 'name phone' },
      })
      .populate('assignedVehicleId', 'registrationNumber type')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Shipment.countDocuments(filter),
  ]);

  return {
    deliveries: deliveries.map((d) => d.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getOperationsSummary(req) {
  const tenantFilter = buildTenantFilter(req);
  const branchFilter =
    req.user.role === ROLES.BRANCH_MANAGER
      ? { branchId: { $in: req.user.assignedBranchIds || [] } }
      : {};

  const shipmentScope =
    req.user.role === ROLES.BRANCH_MANAGER
      ? {
          ...tenantFilter,
          $or: [
            { originBranchId: { $in: req.user.assignedBranchIds || [] } },
            { destinationBranchId: { $in: req.user.assignedBranchIds || [] } },
          ],
        }
      : tenantFilter;

  const [
    activeTrips,
    completedTrips,
    availableVehicles,
    assignedVehicles,
    maintenanceVehicles,
    availableAgents,
    deliveringAgents,
    pendingDeliveries,
    completedDeliveries,
    failedDeliveries,
    returnedDeliveries,
  ] = await Promise.all([
    DeliveryTrip.countDocuments({
      ...tenantFilter,
      ...branchFilter,
      status: { $in: ACTIVE_TRIP_STATUSES },
    }),
    DeliveryTrip.countDocuments({
      ...tenantFilter,
      ...branchFilter,
      status: 'Completed',
    }),
    Vehicle.countDocuments({ ...tenantFilter, ...branchFilter, status: 'available', isActive: true }),
    Vehicle.countDocuments({
      ...tenantFilter,
      ...branchFilter,
      status: { $in: ['assigned', 'on_trip'] },
      isActive: true,
    }),
    Vehicle.countDocuments({ ...tenantFilter, ...branchFilter, status: 'maintenance' }),
    DeliveryAgent.countDocuments({
      ...tenantFilter,
      ...branchFilter,
      availabilityStatus: 'available',
      isActive: true,
    }),
    DeliveryAgent.countDocuments({
      ...tenantFilter,
      ...branchFilter,
      availabilityStatus: { $in: ['assigned', 'on_delivery'] },
      isActive: true,
    }),
    Shipment.countDocuments({
      ...shipmentScope,
      status: {
        $in: ['Confirmed', 'Picked Up', 'At Warehouse', 'Processing', 'In Transit', 'Out for Delivery'],
      },
    }),
    Shipment.countDocuments({ ...shipmentScope, status: 'Delivered' }),
    Shipment.countDocuments({ ...shipmentScope, status: 'Failed' }),
    Shipment.countDocuments({ ...shipmentScope, status: 'Returned' }),
  ]);

  const totalAttempted = completedDeliveries + failedDeliveries;
  const deliverySuccessRate =
    totalAttempted > 0 ? Math.round((completedDeliveries / totalAttempted) * 100) : 0;

  return {
    summary: {
      activeTrips,
      completedTrips,
      availableVehicles,
      assignedVehicles,
      maintenanceVehicles,
      availableAgents,
      deliveringAgents,
      pendingDeliveries,
      completedDeliveries,
      failedDeliveries,
      returnedDeliveries,
      deliverySuccessRate,
    },
  };
}

export async function startDelivery(shipmentId, payload, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }
  await assertShipmentScope(shipment, req);

  const prevStatus = shipment.status;
  const nextStatus = 'Out for Delivery';

  if (!isValidStatusTransition(prevStatus, nextStatus)) {
    throw new AppError(
      `Cannot start delivery from '${prevStatus}' status`,
      409,
      [],
      'INVALID_STATUS_TRANSITION'
    );
  }
  if (!canRoleTransitionTo(req.user.role, nextStatus)) {
    throw new AppError('Not authorized to start delivery', 403, [], 'FORBIDDEN');
  }

  const locationLabel =
    payload.locationLabel || shipment.lastKnownLocation?.label || 'Out for Delivery';

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    shipment.status = nextStatus;
    shipment.lastKnownLocation = {
      ...(shipment.lastKnownLocation || {}),
      label: locationLabel,
      updatedAt: new Date(),
    };
    await shipment.save(opts);

    if (shipment.assignedAgentId) {
      await DeliveryAgent.updateOne(
        { _id: shipment.assignedAgentId, availabilityStatus: { $in: ['available', 'assigned'] } },
        { $set: { availabilityStatus: 'on_delivery' } },
        opts
      );
    }

    await ShipmentEvent.create(
      [
        {
          companyId: shipment.companyId,
          shipmentId: shipment._id,
          trackingNumber: shipment.trackingNumber,
          previousStatus: prevStatus,
          status: nextStatus,
          title: 'Out for Delivery',
          description: payload.notes || 'Delivery agent started delivery run',
          locationLabel,
          actorUserId: req.user._id,
        },
      ],
      opts
    );

    await recordActivity(
      {
        companyId: shipment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'delivery.start',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        req,
        metadata: { trackingNumber: shipment.trackingNumber },
      },
      session
    );
  });

  const eventPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    previousStatus: prevStatus,
    status: nextStatus,
    locationLabel,
    updatedAt: new Date().toISOString(),
  };
  emitToCompany(shipment.companyId, 'delivery:started', eventPayload);
  emitToCompany(shipment.companyId, 'shipment:status_updated', eventPayload);
  emitToShipment(shipment._id, 'shipment:status_updated', eventPayload);
  emitToTracking(shipment.trackingNumber, 'shipment:status_updated', eventPayload);

  return { shipment: shipment.toJSON() };
}

export async function completeDelivery(shipmentId, payload, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }
  await assertShipmentScope(shipment, req);

  if (shipment.status === 'Delivered') {
    throw new AppError('Shipment has already been delivered', 409, [], 'DUPLICATE_DELIVERY');
  }

  const prevStatus = shipment.status;
  const nextStatus = 'Delivered';
  if (!isValidStatusTransition(prevStatus, nextStatus)) {
    throw new AppError(
      `Cannot complete delivery from '${prevStatus}' status (must be 'Out for Delivery')`,
      409,
      [],
      'INVALID_STATUS_TRANSITION'
    );
  }
  if (!canRoleTransitionTo(req.user.role, nextStatus)) {
    throw new AppError('Not authorized to complete delivery', 403, [], 'FORBIDDEN');
  }

  const savedPhoto = await savePodPhoto(shipment.companyId, shipment._id, payload.photoDataUrl);
  const now = new Date();
  const attemptNumber = Number(shipment.deliveryAttemptCount || 0) + 1;
  const locationLabel =
    payload.locationLabel ||
    shipment.recipient?.address?.city ||
    shipment.lastKnownLocation?.label ||
    'Delivered';

  let postCommitInventoryEntries = [];

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    shipment.status = nextStatus;
    shipment.deliveredAt = now;
    shipment.deliveryAttemptCount = attemptNumber;
    shipment.deliveryAttempts.push({
      attemptNumber,
      status: 'delivered',
      notes: payload.notes || '',
      timestamp: now,
      agentId: shipment.assignedAgentId || null,
      actorUserId: req.user._id,
    });
    shipment.proofOfDelivery = {
      recipientName: payload.recipientName,
      deliveredAt: now,
      signatureDataUrl: payload.signatureDataUrl || '',
      photoFileName: savedPhoto?.fileName || '',
      photoMimeType: savedPhoto?.mimeType || '',
      notes: payload.notes || '',
      recordedByUserId: req.user._id,
    };
    shipment.lastKnownLocation = {
      ...(shipment.lastKnownLocation || {}),
      label: locationLabel,
      updatedAt: now,
    };

    if (shipment.inventoryReserved) {
      postCommitInventoryEntries = await commitReservedInventoryOnDelivery({
        companyId: shipment.companyId,
        shipment,
        actorUserId: req.user._id,
        session,
      });
      shipment.inventoryReserved = false;
    }

    await shipment.save(opts);

    if (shipment.assignedAgentId) {
      await DeliveryAgent.updateOne(
        { _id: shipment.assignedAgentId },
        {
          $inc: {
            'metrics.totalDeliveries': 1,
            'metrics.successfulDeliveries': 1,
          },
        },
        opts
      );
    }

    await updateRouteStopForShipment(
      shipment.companyId,
      shipment._id,
      'Completed',
      payload.notes || `Received by ${payload.recipientName}`,
      session
    );

    await ShipmentEvent.create(
      [
        {
          companyId: shipment.companyId,
          shipmentId: shipment._id,
          trackingNumber: shipment.trackingNumber,
          previousStatus: prevStatus,
          status: nextStatus,
          title: 'Delivered',
          description: `Delivered to ${payload.recipientName}${payload.notes ? ` — ${payload.notes}` : ''}`,
          locationLabel,
          actorUserId: req.user._id,
        },
      ],
      opts
    );

    await recordActivity(
      {
        companyId: shipment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'delivery.complete',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        req,
        metadata: {
          trackingNumber: shipment.trackingNumber,
          recipientName: payload.recipientName,
          hasPhoto: Boolean(savedPhoto),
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

  const eventPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    previousStatus: prevStatus,
    status: nextStatus,
    recipientName: payload.recipientName,
    deliveredAt: now.toISOString(),
  };
  emitToCompany(shipment.companyId, 'delivery:completed', eventPayload);
  emitToCompany(shipment.companyId, 'shipment:status_updated', eventPayload);
  emitToShipment(shipment._id, 'shipment:status_updated', eventPayload);
  emitToTracking(shipment.trackingNumber, 'shipment:status_updated', eventPayload);

  await notifyCompanyRoles({
    companyId: shipment.companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    branchId: shipment.originBranchId || shipment.destinationBranchId,
    excludeUserId: req.user._id,
    type: 'shipment_status',
    title: `Delivered: ${shipment.trackingNumber}`,
    message: `Shipment ${shipment.trackingNumber} delivered to ${payload.recipientName}.`,
    severity: 'success',
    resourceType: 'Shipment',
    resourceId: shipment._id,
    dedupKey: `delivery_complete:${shipment._id}`,
  });

  return { shipment: shipment.toJSON() };
}

export async function failDelivery(shipmentId, payload, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }
  await assertShipmentScope(shipment, req);

  const prevStatus = shipment.status;
  const nextStatus = 'Failed';
  if (!isValidStatusTransition(prevStatus, nextStatus)) {
    throw new AppError(
      `Cannot mark delivery failed from '${prevStatus}' status`,
      409,
      [],
      'INVALID_STATUS_TRANSITION'
    );
  }
  if (!canRoleTransitionTo(req.user.role, nextStatus)) {
    throw new AppError('Not authorized to record delivery failure', 403, [], 'FORBIDDEN');
  }

  const now = new Date();
  const attemptNumber = Number(shipment.deliveryAttemptCount || 0) + 1;
  const locationLabel =
    payload.locationLabel || shipment.lastKnownLocation?.label || 'Delivery Attempt';

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    shipment.status = nextStatus;
    shipment.failureReason = payload.reason;
    shipment.deliveryAttemptCount = attemptNumber;
    shipment.deliveryAttempts.push({
      attemptNumber,
      status: 'failed',
      reason: payload.reason,
      notes: payload.notes || '',
      timestamp: now,
      agentId: shipment.assignedAgentId || null,
      actorUserId: req.user._id,
    });
    await shipment.save(opts);

    if (shipment.assignedAgentId) {
      await DeliveryAgent.updateOne(
        { _id: shipment.assignedAgentId },
        {
          $inc: {
            'metrics.totalDeliveries': 1,
            'metrics.failedDeliveries': 1,
          },
        },
        opts
      );
    }

    await updateRouteStopForShipment(
      shipment.companyId,
      shipment._id,
      'Failed',
      payload.reason,
      session
    );

    await ShipmentEvent.create(
      [
        {
          companyId: shipment.companyId,
          shipmentId: shipment._id,
          trackingNumber: shipment.trackingNumber,
          previousStatus: prevStatus,
          status: nextStatus,
          title: `Delivery failed (Attempt #${attemptNumber})`,
          description: `${payload.reason}${payload.notes ? ` — ${payload.notes}` : ''}`,
          locationLabel,
          actorUserId: req.user._id,
        },
      ],
      opts
    );

    await recordActivity(
      {
        companyId: shipment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'delivery.fail',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        req,
        metadata: {
          trackingNumber: shipment.trackingNumber,
          reason: payload.reason,
          attemptNumber,
        },
      },
      session
    );
  });

  const eventPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    previousStatus: prevStatus,
    status: nextStatus,
    reason: payload.reason,
    attemptNumber,
    updatedAt: now.toISOString(),
  };
  emitToCompany(shipment.companyId, 'delivery:failed', eventPayload);
  emitToCompany(shipment.companyId, 'shipment:status_updated', eventPayload);
  emitToShipment(shipment._id, 'shipment:status_updated', eventPayload);
  emitToTracking(shipment.trackingNumber, 'shipment:status_updated', eventPayload);

  await notifyCompanyRoles({
    companyId: shipment.companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    branchId: shipment.originBranchId || shipment.destinationBranchId,
    excludeUserId: req.user._id,
    type: 'shipment_status',
    title: `Delivery failed: ${shipment.trackingNumber}`,
    message: `Attempt #${attemptNumber} failed: ${payload.reason}.`,
    severity: 'warning',
    resourceType: 'Shipment',
    resourceId: shipment._id,
    dedupKey: `delivery_fail:${shipment._id}:${attemptNumber}`,
  });

  return { shipment: shipment.toJSON() };
}

export async function rescheduleDelivery(shipmentId, payload, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }
  await assertShipmentScope(shipment, req);

  if (shipment.status !== 'Failed') {
    throw new AppError(
      'Only Failed shipments can be rescheduled for redelivery',
      409,
      [],
      'INVALID_STATUS_TRANSITION'
    );
  }
  if (!canRoleTransitionTo(req.user.role, 'Out for Delivery')) {
    throw new AppError('Not authorized to reschedule delivery', 403, [], 'FORBIDDEN');
  }

  const locationLabel =
    payload.locationLabel || shipment.lastKnownLocation?.label || 'Redelivery Dispatched';

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    shipment.status = 'Out for Delivery';
    await shipment.save(opts);

    await updateRouteStopForShipment(
      shipment.companyId,
      shipment._id,
      'Pending',
      'Rescheduled for redelivery',
      session
    );

    await ShipmentEvent.create(
      [
        {
          companyId: shipment.companyId,
          shipmentId: shipment._id,
          trackingNumber: shipment.trackingNumber,
          previousStatus: 'Failed',
          status: 'Out for Delivery',
          title: 'Delivery rescheduled',
          description: payload.notes || 'Rescheduled for next delivery attempt',
          locationLabel,
          actorUserId: req.user._id,
        },
      ],
      opts
    );
  });

  const eventPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    previousStatus: 'Failed',
    status: 'Out for Delivery',
    updatedAt: new Date().toISOString(),
  };
  emitToCompany(shipment.companyId, 'shipment:status_updated', eventPayload);
  emitToShipment(shipment._id, 'shipment:status_updated', eventPayload);
  emitToTracking(shipment.trackingNumber, 'shipment:status_updated', eventPayload);

  return { shipment: shipment.toJSON() };
}

export async function returnDelivery(shipmentId, payload, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }
  await assertShipmentScope(shipment, req);

  const prevStatus = shipment.status;
  const nextStatus = 'Returned';
  if (!isValidStatusTransition(prevStatus, nextStatus)) {
    throw new AppError(
      `Cannot return shipment from '${prevStatus}' status`,
      409,
      [],
      'INVALID_STATUS_TRANSITION'
    );
  }
  if (!canRoleTransitionTo(req.user.role, nextStatus)) {
    throw new AppError('Not authorized to return shipment to warehouse', 403, [], 'FORBIDDEN');
  }

  const locationLabel =
    payload.locationLabel || shipment.lastKnownLocation?.label || 'Returned to Warehouse';
  let releasedInventory = [];

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    shipment.status = nextStatus;

    if (shipment.inventoryReserved) {
      releasedInventory = await releaseInventoryForShipment({
        companyId: shipment.companyId,
        shipment,
        actorUserId: req.user._id,
        reason: payload.reason || 'Returned to warehouse',
        session,
      });
      shipment.inventoryReserved = false;
    }

    await shipment.save(opts);

    await ShipmentEvent.create(
      [
        {
          companyId: shipment.companyId,
          shipmentId: shipment._id,
          trackingNumber: shipment.trackingNumber,
          previousStatus: prevStatus,
          status: nextStatus,
          title: 'Returned to warehouse',
          description: payload.reason || payload.notes || 'Shipment returned after failed delivery',
          locationLabel,
          actorUserId: req.user._id,
        },
      ],
      opts
    );
  });

  if (releasedInventory.length > 0) {
    await emitPostCommitInventoryUpdates(shipment.companyId, releasedInventory, req.user._id);
  }

  const eventPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    previousStatus: prevStatus,
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };
  emitToCompany(shipment.companyId, 'shipment:status_updated', eventPayload);
  emitToShipment(shipment._id, 'shipment:status_updated', eventPayload);
  emitToTracking(shipment.trackingNumber, 'shipment:status_updated', eventPayload);

  return { shipment: shipment.toJSON() };
}

export async function getPodFileForShipment(shipmentId, req) {
  const shipment = await Shipment.findById(shipmentId);
  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'NOT_FOUND');
  }
  await assertShipmentScope(shipment, req);

  const fileName = shipment.proofOfDelivery?.photoFileName;
  if (!fileName) {
    throw new AppError('No proof-of-delivery photo found for this shipment', 404, [], 'NOT_FOUND');
  }

  const safeName = path.basename(fileName);
  const fullPath = path.join(POD_ROOT_DIR, String(shipment.companyId), safeName);
  try {
    await fs.access(fullPath);
  } catch {
    throw new AppError('Proof-of-delivery file not found on storage', 404, [], 'NOT_FOUND');
  }

  return {
    fullPath,
    mimeType: shipment.proofOfDelivery?.photoMimeType || 'image/jpeg',
  };
}
