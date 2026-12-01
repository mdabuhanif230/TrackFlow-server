import crypto from 'node:crypto';
import {
  ACTIVE_TRIP_STATUSES,
  DeliveryTrip,
  TERMINAL_TRIP_STATUSES,
  TRIP_TRANSITIONS,
} from '../models/DeliveryTrip.model.js';
import { DeliveryRoute } from '../models/DeliveryRoute.model.js';
import { Branch } from '../models/Branch.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { Vehicle } from '../models/Vehicle.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { ROLES } from '../constants/roles.js';
import { TERMINAL_SHIPMENT_STATUSES } from '../constants/shipmentStatuses.js';
import { AppError } from '../utils/AppError.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { recordActivity } from './activityLog.service.js';
import { emitToCompany } from './realtime.service.js';
import { notifyUsers } from './notification.service.js';

function generateTripReference() {
  const now = new Date();
  const yymmdd = [
    String(now.getUTCFullYear()).slice(-2),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    String(now.getUTCDate()).padStart(2, '0'),
  ].join('');
  return `TRP-${yymmdd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function resolveAgentForUser(companyId, userId) {
  return DeliveryAgent.findOne({ companyId, userId }).select('_id');
}

async function assertTripScope(trip, req) {
  assertTenantAccess(trip.companyId, req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(trip.branchId?._id || trip.branchId, req);
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await resolveAgentForUser(trip.companyId, req.user._id);
    const assignedAgentId = trip.deliveryAgentId?._id || trip.deliveryAgentId;
    if (!agent || !assignedAgentId || String(assignedAgentId) !== String(agent._id)) {
      throw new AppError('Access denied for this delivery trip', 403, [], 'AGENT_SCOPE_DENIED');
    }
  }
}

async function validateShipmentsForTrip(companyId, shipmentIds, excludeTripId = null) {
  if (!shipmentIds || shipmentIds.length === 0) {
    return { shipments: [], totalWeightKg: 0 };
  }

  const uniqueIds = [...new Set(shipmentIds.map(String))];
  const shipments = await Shipment.find({
    _id: { $in: uniqueIds },
    companyId,
  });

  if (shipments.length !== uniqueIds.length) {
    throw new AppError(
      'One or more shipments were not found in this company',
      404,
      [],
      'INVALID_SHIPMENT'
    );
  }

  for (const s of shipments) {
    if (TERMINAL_SHIPMENT_STATUSES.includes(s.status)) {
      throw new AppError(
        `Shipment ${s.trackingNumber} is in terminal status '${s.status}' and cannot be added to a trip`,
        409,
        [],
        'SHIPMENT_TERMINAL_STATE'
      );
    }
  }

  const conflictFilter = {
    companyId,
    status: { $in: ACTIVE_TRIP_STATUSES },
    shipmentIds: { $in: uniqueIds },
  };
  if (excludeTripId) {
    conflictFilter._id = { $ne: excludeTripId };
  }
  const conflictingTrip = await DeliveryTrip.findOne(conflictFilter).select('tripReference');
  if (conflictingTrip) {
    throw new AppError(
      `One or more shipments are already assigned to active trip ${conflictingTrip.tripReference}`,
      409,
      [],
      'SHIPMENT_TRIP_CONFLICT'
    );
  }

  const totalWeightKg = shipments.reduce(
    (sum, s) => sum + Number(s.parcel?.weightKg || 0),
    0
  );

  return { shipments, totalWeightKg };
}

async function validateAgentAndVehicleForTrip(
  companyId,
  { deliveryAgentId, vehicleId, totalWeightKg = 0, excludeTripId = null }
) {
  let agent = null;
  let vehicle = null;

  if (deliveryAgentId) {
    agent = await DeliveryAgent.findOne({ _id: deliveryAgentId, companyId });
    if (!agent || !agent.isActive) {
      throw new AppError('Delivery agent not found or inactive', 404, [], 'INVALID_AGENT');
    }
    if (['off_duty', 'suspended', 'on_delivery'].includes(agent.availabilityStatus)) {
      throw new AppError(
        `Delivery agent is currently '${agent.availabilityStatus}' and cannot be assigned`,
        409,
        [],
        'AGENT_UNAVAILABLE'
      );
    }
    const agentConflict = await DeliveryTrip.findOne({
      companyId,
      deliveryAgentId: agent._id,
      status: { $in: ACTIVE_TRIP_STATUSES },
      ...(excludeTripId ? { _id: { $ne: excludeTripId } } : {}),
    }).select('tripReference');
    if (agentConflict) {
      throw new AppError(
        `Delivery agent already has an active trip (${agentConflict.tripReference})`,
        409,
        [],
        'AGENT_TRIP_CONFLICT'
      );
    }
  }

  if (vehicleId) {
    vehicle = await Vehicle.findOne({ _id: vehicleId, companyId });
    if (!vehicle || !vehicle.isActive) {
      throw new AppError('Vehicle not found or inactive', 404, [], 'INVALID_VEHICLE');
    }
    if (['maintenance', 'inactive', 'on_trip'].includes(vehicle.status)) {
      throw new AppError(
        `Vehicle is currently '${vehicle.status}' and cannot be assigned`,
        409,
        [],
        'VEHICLE_UNAVAILABLE'
      );
    }
    const vehicleConflict = await DeliveryTrip.findOne({
      companyId,
      vehicleId: vehicle._id,
      status: { $in: ACTIVE_TRIP_STATUSES },
      ...(excludeTripId ? { _id: { $ne: excludeTripId } } : {}),
    }).select('tripReference');
    if (vehicleConflict) {
      throw new AppError(
        `Vehicle already has an active trip (${vehicleConflict.tripReference})`,
        409,
        [],
        'VEHICLE_TRIP_CONFLICT'
      );
    }
    if (totalWeightKg > Number(vehicle.capacityKg || 0)) {
      throw new AppError(
        `Total shipment weight (${totalWeightKg} kg) exceeds vehicle capacity (${vehicle.capacityKg} kg)`,
        409,
        [],
        'VEHICLE_CAPACITY_EXCEEDED'
      );
    }
  }

  return { agent, vehicle };
}

function buildRouteStopsFromShipments(shipments) {
  return shipments.map((s, idx) => {
    const addr = s.recipient?.address || {};
    const addressLabel =
      [addr.street, addr.area, addr.city, addr.district].filter(Boolean).join(', ') ||
      'Destination';
    return {
      sequence: idx + 1,
      shipmentId: s._id,
      trackingNumber: s.trackingNumber,
      recipientName: s.recipient?.name || '',
      addressLabel,
      coordinates: s.lastKnownLocation?.coordinates,
      status: 'Pending',
    };
  });
}

export async function listTrips(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt', 'status'], 'createdAt');
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;

  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter.branchId = { $in: req.user.assignedBranchIds || [] };
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await resolveAgentForUser(req.tenantId, req.user._id);
    filter.deliveryAgentId = agent?._id || null;
  }

  if (query.status) filter.status = query.status;
  if (query.branchId) filter.branchId = query.branchId;
  if (query.deliveryAgentId) filter.deliveryAgentId = query.deliveryAgentId;
  if (query.vehicleId) filter.vehicleId = query.vehicleId;

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [{ tripReference: searchRegex }, { notes: searchRegex }];
  }

  const [trips, total] = await Promise.all([
    DeliveryTrip.find(filter)
      .populate('branchId', 'name code')
      .populate({
        path: 'deliveryAgentId',
        select: 'employeeCode phone availabilityStatus userId',
        populate: { path: 'userId', select: 'name phone' },
      })
      .populate('vehicleId', 'registrationNumber type makeModel capacityKg status')
      .populate('routeId', 'name estimatedDistanceKm estimatedDurationMin distanceSource stops')
      .sort({ createdAt: sortOrder })
      .skip(skip)
      .limit(limit),
    DeliveryTrip.countDocuments(filter),
  ]);

  return {
    trips: trips.map((t) => t.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getTripById(tripId, req) {
  const trip = await DeliveryTrip.findById(tripId)
    .populate('branchId', 'name code address.city')
    .populate({
      path: 'deliveryAgentId',
      select: 'employeeCode phone availabilityStatus userId',
      populate: { path: 'userId', select: 'name email phone' },
    })
    .populate('vehicleId', 'registrationNumber type makeModel capacityKg status')
    .populate('shipmentIds', 'trackingNumber status parcel.weightKg recipient.name recipient.address.city deliveryAttemptCount')
    .populate('routeId')
    .populate('createdByUserId', 'name role')
    .populate('events.actorUserId', 'name role');

  if (!trip) {
    throw new AppError('Delivery trip not found', 404, [], 'NOT_FOUND');
  }

  await assertTripScope(trip, req);
  return { trip: trip.toJSON() };
}

export async function createTrip(payload, req) {
  const companyId = req.tenantId;
  if (!companyId) {
    throw new AppError('Company context is required', 400, [], 'TENANT_REQUIRED');
  }

  const branch = await Branch.findOne({ _id: payload.branchId, companyId });
  if (!branch) {
    throw new AppError('Branch not found in this company', 404, [], 'INVALID_BRANCH');
  }
  if (req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(branch._id, req);
  }

  const { shipments, totalWeightKg } = await validateShipmentsForTrip(
    companyId,
    payload.shipmentIds || []
  );

  const { agent, vehicle } = await validateAgentAndVehicleForTrip(companyId, {
    deliveryAgentId: payload.deliveryAgentId,
    vehicleId: payload.vehicleId,
    totalWeightKg,
  });

  const initialStatus =
    agent && vehicle ? 'Assigned' : shipments.length > 0 ? 'Planned' : 'Draft';
  const tripReference = generateTripReference();

  const createdTripId = await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    const [trip] = await DeliveryTrip.create(
      [
        {
          tripReference,
          companyId,
          branchId: branch._id,
          deliveryAgentId: agent?._id || null,
          vehicleId: vehicle?._id || null,
          shipmentIds: shipments.map((s) => s._id),
          status: initialStatus,
          totalWeightKg,
          plannedStartAt: payload.plannedStartAt ? new Date(payload.plannedStartAt) : null,
          notes: payload.notes || '',
          createdByUserId: req.user._id,
          events: [
            {
              status: initialStatus,
              title: 'Delivery trip created',
              description: `Trip ${tripReference} initialized with ${shipments.length} shipment(s)`,
              actorUserId: req.user._id,
            },
          ],
          assignmentHistory:
            agent || vehicle
              ? [
                  {
                    deliveryAgentId: agent?._id || null,
                    vehicleId: vehicle?._id || null,
                    assignedBy: req.user._id,
                    notes: 'Initial trip assignment',
                  },
                ]
              : [],
        },
      ],
      opts
    );

    const [route] = await DeliveryRoute.create(
      [
        {
          companyId,
          branchId: branch._id,
          tripId: trip._id,
          name: payload.routeName || `${tripReference} Route`,
          stops: buildRouteStopsFromShipments(shipments),
          distanceSource: 'unavailable',
          createdByUserId: req.user._id,
        },
      ],
      opts
    );

    trip.routeId = route._id;
    await trip.save(opts);

    if (agent) {
      await DeliveryAgent.updateOne(
        { _id: agent._id },
        { $set: { availabilityStatus: 'assigned' } },
        opts
      );
    }
    if (vehicle) {
      await Vehicle.updateOne(
        { _id: vehicle._id },
        { $set: { status: 'assigned' } },
        opts
      );
    }

    if (shipments.length > 0 && (agent || vehicle)) {
      await Shipment.updateMany(
        { _id: { $in: shipments.map((s) => s._id) }, companyId },
        {
          $set: {
            ...(agent ? { assignedAgentId: agent._id } : {}),
            ...(vehicle ? { assignedVehicleId: vehicle._id } : {}),
          },
        },
        opts
      );
    }

    await recordActivity(
      {
        companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'trip.create',
        resourceType: 'DeliveryTrip',
        resourceId: trip._id,
        req,
        metadata: { tripReference, status: initialStatus, shipmentCount: shipments.length },
      },
      session
    );

    return trip._id;
  });

  emitToCompany(companyId, 'trip:created', {
    tripId: String(createdTripId),
    tripReference,
    status: initialStatus,
    branchId: String(branch._id),
    createdAt: new Date().toISOString(),
  });

  if (agent) {
    await notifyUsers({
      companyId,
      userIds: [agent.userId],
      type: 'delivery_assigned',
      title: `Trip assigned: ${tripReference}`,
      message: `You have been assigned to delivery trip ${tripReference} (${shipments.length} shipments).`,
      severity: 'info',
      resourceType: 'DeliveryAgent',
      resourceId: agent._id,
      dedupKey: `trip_assigned:${createdTripId}:${agent._id}`,
    });
  }

  return getTripById(createdTripId, req);
}

export async function assignTripResources(tripId, payload, req) {
  const trip = await DeliveryTrip.findById(tripId);
  if (!trip) {
    throw new AppError('Delivery trip not found', 404, [], 'NOT_FOUND');
  }
  await assertTripScope(trip, req);

  if (['Started', 'In Progress', ...TERMINAL_TRIP_STATUSES].includes(trip.status)) {
    throw new AppError(
      `Cannot reassign resources once trip is '${trip.status}'`,
      409,
      [],
      'TRIP_LOCKED'
    );
  }

  const nextAgentId =
    payload.deliveryAgentId !== undefined ? payload.deliveryAgentId : trip.deliveryAgentId;
  const nextVehicleId =
    payload.vehicleId !== undefined ? payload.vehicleId : trip.vehicleId;

  const { agent, vehicle } = await validateAgentAndVehicleForTrip(trip.companyId, {
    deliveryAgentId: nextAgentId,
    vehicleId: nextVehicleId,
    totalWeightKg: trip.totalWeightKg,
    excludeTripId: trip._id,
  });

  const prevAgentId = trip.deliveryAgentId;
  const prevVehicleId = trip.vehicleId;

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};

    if (prevAgentId && String(prevAgentId) !== String(nextAgentId || '')) {
      await DeliveryAgent.updateOne(
        { _id: prevAgentId, availabilityStatus: 'assigned' },
        { $set: { availabilityStatus: 'available' } },
        opts
      );
    }
    if (prevVehicleId && String(prevVehicleId) !== String(nextVehicleId || '')) {
      await Vehicle.updateOne(
        { _id: prevVehicleId, status: 'assigned' },
        { $set: { status: 'available' } },
        opts
      );
    }

    trip.deliveryAgentId = agent?._id || null;
    trip.vehicleId = vehicle?._id || null;
    if (agent && vehicle && ['Draft', 'Planned'].includes(trip.status)) {
      trip.status = 'Assigned';
    }

    trip.assignmentHistory.unshift({
      deliveryAgentId: trip.deliveryAgentId,
      vehicleId: trip.vehicleId,
      assignedBy: req.user._id,
      notes: payload.notes || 'Trip resources assigned',
    });

    trip.events.unshift({
      status: trip.status,
      title: 'Trip resources assigned',
      description: payload.notes || 'Updated delivery agent and/or vehicle assignment',
      actorUserId: req.user._id,
    });

    await trip.save(opts);

    if (agent) {
      await DeliveryAgent.updateOne(
        { _id: agent._id },
        { $set: { availabilityStatus: 'assigned' } },
        opts
      );
    }
    if (vehicle) {
      await Vehicle.updateOne(
        { _id: vehicle._id },
        { $set: { status: 'assigned' } },
        opts
      );
    }

    if (trip.shipmentIds.length > 0) {
      await Shipment.updateMany(
        { _id: { $in: trip.shipmentIds }, companyId: trip.companyId },
        {
          $set: {
            assignedAgentId: trip.deliveryAgentId,
            assignedVehicleId: trip.vehicleId,
          },
        },
        opts
      );
    }

    await recordActivity(
      {
        companyId: trip.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'trip.assign',
        resourceType: 'DeliveryTrip',
        resourceId: trip._id,
        req,
        metadata: {
          deliveryAgentId: trip.deliveryAgentId ? String(trip.deliveryAgentId) : null,
          vehicleId: trip.vehicleId ? String(trip.vehicleId) : null,
        },
      },
      session
    );
  });

  emitToCompany(trip.companyId, 'trip:assigned', {
    tripId: String(trip._id),
    tripReference: trip.tripReference,
    status: trip.status,
    deliveryAgentId: trip.deliveryAgentId ? String(trip.deliveryAgentId) : null,
    vehicleId: trip.vehicleId ? String(trip.vehicleId) : null,
    updatedAt: new Date().toISOString(),
  });

  if (agent) {
    await notifyUsers({
      companyId: trip.companyId,
      userIds: [agent.userId],
      type: 'delivery_assigned',
      title: `Trip assigned: ${trip.tripReference}`,
      message: `You have been assigned to delivery trip ${trip.tripReference}.`,
      severity: 'info',
      resourceType: 'DeliveryAgent',
      resourceId: agent._id,
      dedupKey: `trip_assigned:${trip._id}:${agent._id}`,
    });
  }

  return getTripById(trip._id, req);
}

export async function addShipmentsToTrip(tripId, shipmentIds, req) {
  const trip = await DeliveryTrip.findById(tripId);
  if (!trip) {
    throw new AppError('Delivery trip not found', 404, [], 'NOT_FOUND');
  }
  await assertTripScope(trip, req);

  if (['Started', 'In Progress', ...TERMINAL_TRIP_STATUSES].includes(trip.status)) {
    throw new AppError(
      `Cannot add shipments once trip is '${trip.status}'`,
      409,
      [],
      'TRIP_LOCKED'
    );
  }

  const mergedIds = [...new Set([...trip.shipmentIds.map(String), ...shipmentIds.map(String)])];
  const { shipments, totalWeightKg } = await validateShipmentsForTrip(
    trip.companyId,
    mergedIds,
    trip._id
  );

  if (trip.vehicleId) {
    const vehicle = await Vehicle.findById(trip.vehicleId).select('capacityKg');
    if (vehicle && totalWeightKg > Number(vehicle.capacityKg || 0)) {
      throw new AppError(
        `Total shipment weight (${totalWeightKg} kg) exceeds vehicle capacity (${vehicle.capacityKg} kg)`,
        409,
        [],
        'VEHICLE_CAPACITY_EXCEEDED'
      );
    }
  }

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    trip.shipmentIds = shipments.map((s) => s._id);
    trip.totalWeightKg = totalWeightKg;
    if (trip.status === 'Draft' && shipments.length > 0) {
      trip.status = 'Planned';
    }
    trip.events.unshift({
      status: trip.status,
      title: 'Shipments added to trip',
      description: `Trip now contains ${shipments.length} shipment(s) (${totalWeightKg} kg)`,
      actorUserId: req.user._id,
    });
    await trip.save(opts);

    if (trip.routeId) {
      const route = await DeliveryRoute.findById(trip.routeId, null, opts);
      if (route) {
        const existingIds = new Set(
          (route.stops || []).map((st) => (st.shipmentId ? String(st.shipmentId) : ''))
        );
        const newShipments = shipments.filter((s) => !existingIds.has(String(s._id)));
        const startSeq = route.stops.length + 1;
        const appended = buildRouteStopsFromShipments(newShipments).map((st, idx) => ({
          ...st,
          sequence: startSeq + idx,
        }));
        route.stops.push(...appended);
        await route.save(opts);
      }
    }

    if (trip.deliveryAgentId || trip.vehicleId) {
      await Shipment.updateMany(
        { _id: { $in: shipments.map((s) => s._id) }, companyId: trip.companyId },
        {
          $set: {
            ...(trip.deliveryAgentId ? { assignedAgentId: trip.deliveryAgentId } : {}),
            ...(trip.vehicleId ? { assignedVehicleId: trip.vehicleId } : {}),
          },
        },
        opts
      );
    }
  });

  return getTripById(trip._id, req);
}

export async function removeShipmentsFromTrip(tripId, shipmentIds, req) {
  const trip = await DeliveryTrip.findById(tripId);
  if (!trip) {
    throw new AppError('Delivery trip not found', 404, [], 'NOT_FOUND');
  }
  await assertTripScope(trip, req);

  if (['Started', 'In Progress', ...TERMINAL_TRIP_STATUSES].includes(trip.status)) {
    throw new AppError(
      `Cannot remove shipments once trip is '${trip.status}'`,
      409,
      [],
      'TRIP_LOCKED'
    );
  }

  const removeSet = new Set(shipmentIds.map(String));
  const remainingIds = trip.shipmentIds.map(String).filter((id) => !removeSet.has(id));
  const remainingShipments = await Shipment.find({
    _id: { $in: remainingIds },
    companyId: trip.companyId,
  });
  const totalWeightKg = remainingShipments.reduce(
    (sum, s) => sum + Number(s.parcel?.weightKg || 0),
    0
  );

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    trip.shipmentIds = remainingShipments.map((s) => s._id);
    trip.totalWeightKg = totalWeightKg;
    trip.events.unshift({
      status: trip.status,
      title: 'Shipments removed from trip',
      description: `Removed ${removeSet.size} shipment(s) before trip start`,
      actorUserId: req.user._id,
    });
    await trip.save(opts);

    if (trip.routeId) {
      const route = await DeliveryRoute.findById(trip.routeId, null, opts);
      if (route) {
        route.stops = (route.stops || [])
          .filter((st) => !st.shipmentId || !removeSet.has(String(st.shipmentId)))
          .map((st, idx) => ({ ...(st.toObject?.() || st), sequence: idx + 1 }));
        await route.save(opts);
      }
    }
  });

  return getTripById(trip._id, req);
}

export async function updateTripStatus(tripId, payload, req) {
  const trip = await DeliveryTrip.findById(tripId);
  if (!trip) {
    throw new AppError('Delivery trip not found', 404, [], 'NOT_FOUND');
  }
  await assertTripScope(trip, req);

  const prevStatus = trip.status;
  const nextStatus = payload.status;

  if (TERMINAL_TRIP_STATUSES.includes(prevStatus)) {
    throw new AppError(
      `Cannot modify a ${prevStatus} trip`,
      409,
      [],
      'TRIP_TERMINAL_STATE'
    );
  }

  const allowed = TRIP_TRANSITIONS[prevStatus] || [];
  if (!allowed.includes(nextStatus)) {
    throw new AppError(
      `Invalid trip transition from '${prevStatus}' to '${nextStatus}'`,
      400,
      [],
      'INVALID_TRIP_TRANSITION'
    );
  }

  if (nextStatus === 'Started') {
    if (!trip.deliveryAgentId || !trip.vehicleId) {
      throw new AppError(
        'Both a delivery agent and a vehicle must be assigned before starting a trip',
        409,
        [],
        'TRIP_RESOURCES_REQUIRED'
      );
    }
    if (!trip.shipmentIds || trip.shipmentIds.length === 0) {
      throw new AppError(
        'At least one shipment must be added before starting a trip',
        409,
        [],
        'TRIP_EMPTY'
      );
    }
  }

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    trip.status = nextStatus;

    if (nextStatus === 'Started') {
      trip.startedAt = new Date();
      if (trip.vehicleId) {
        await Vehicle.updateOne({ _id: trip.vehicleId }, { $set: { status: 'on_trip' } }, opts);
      }
      if (trip.deliveryAgentId) {
        await DeliveryAgent.updateOne(
          { _id: trip.deliveryAgentId },
          { $set: { availabilityStatus: 'on_delivery' } },
          opts
        );
      }
    } else if (nextStatus === 'Completed') {
      trip.completedAt = new Date();
      if (trip.vehicleId) {
        await Vehicle.updateOne({ _id: trip.vehicleId }, { $set: { status: 'available' } }, opts);
      }
      if (trip.deliveryAgentId) {
        await DeliveryAgent.updateOne(
          { _id: trip.deliveryAgentId },
          { $set: { availabilityStatus: 'available' } },
          opts
        );
      }
    } else if (nextStatus === 'Cancelled') {
      trip.cancelledAt = new Date();
      trip.cancellationReason = payload.cancellationReason || payload.notes || '';
      if (trip.vehicleId) {
        await Vehicle.updateOne(
          { _id: trip.vehicleId, status: { $in: ['assigned', 'on_trip'] } },
          { $set: { status: 'available' } },
          opts
        );
      }
      if (trip.deliveryAgentId) {
        await DeliveryAgent.updateOne(
          { _id: trip.deliveryAgentId, availabilityStatus: { $in: ['assigned', 'on_delivery'] } },
          { $set: { availabilityStatus: 'available' } },
          opts
        );
      }
    }

    trip.events.unshift({
      status: nextStatus,
      title: `Trip ${nextStatus}`,
      description: payload.notes || payload.cancellationReason || '',
      actorUserId: req.user._id,
    });

    await trip.save(opts);

    await recordActivity(
      {
        companyId: trip.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: `trip.${nextStatus.toLowerCase().replace(/\s+/g, '_')}`,
        resourceType: 'DeliveryTrip',
        resourceId: trip._id,
        req,
        metadata: { tripReference: trip.tripReference, previousStatus: prevStatus, nextStatus },
      },
      session
    );
  });

  const eventMap = {
    Started: 'trip:started',
    Completed: 'trip:completed',
    Cancelled: 'trip:cancelled',
  };
  const socketEvent = eventMap[nextStatus];
  if (socketEvent) {
    emitToCompany(trip.companyId, socketEvent, {
      tripId: String(trip._id),
      tripReference: trip.tripReference,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
  }

  return getTripById(trip._id, req);
}
