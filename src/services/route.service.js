import { DeliveryRoute } from '../models/DeliveryRoute.model.js';
import { DeliveryTrip } from '../models/DeliveryTrip.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { Branch } from '../models/Branch.model.js';
import { Shipment } from '../models/Shipment.model.js';
import { ROLES } from '../constants/roles.js';
import { AppError } from '../utils/AppError.js';
import {
  assertBranchAccess,
  assertTenantAccess,
  buildTenantFilter,
} from '../middleware/tenant.middleware.js';
import { buildPaginationMeta, buildSearchRegex, parsePagination } from '../utils/pagination.js';
import { recordActivity } from './activityLog.service.js';

async function assertRouteScope(route, req) {
  assertTenantAccess(route.companyId, req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    assertBranchAccess(route.branchId?._id || route.branchId, req);
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await DeliveryAgent.findOne({
      companyId: route.companyId,
      userId: req.user._id,
    }).select('_id');
    const tripId = route.tripId?._id || route.tripId;
    if (!agent || !tripId) {
      throw new AppError('Access denied for this route', 403, [], 'AGENT_SCOPE_DENIED');
    }
    const trip = await DeliveryTrip.findOne({
      _id: tripId,
      companyId: route.companyId,
      deliveryAgentId: agent._id,
    }).select('_id');
    if (!trip) {
      throw new AppError('Access denied for this route', 403, [], 'AGENT_SCOPE_DENIED');
    }
  }
}

export async function listRoutes(req, query = {}) {
  const { page, limit, skip } = parsePagination(query, ['createdAt', 'name'], 'createdAt');
  const filter = buildTenantFilter(req);

  if (req.user.role === ROLES.BRANCH_MANAGER) {
    filter.branchId = { $in: req.user.assignedBranchIds || [] };
  } else if (req.user.role === ROLES.DELIVERY_AGENT) {
    const agent = await DeliveryAgent.findOne({
      companyId: req.tenantId,
      userId: req.user._id,
    }).select('_id');
    const tripIds = agent
      ? await DeliveryTrip.find({
          companyId: req.tenantId,
          deliveryAgentId: agent._id,
        }).distinct('_id')
      : [];
    filter.tripId = { $in: tripIds };
  }

  if (query.branchId) filter.branchId = query.branchId;
  if (query.tripId) filter.tripId = query.tripId;

  const searchRegex = buildSearchRegex(query.search);
  if (searchRegex) {
    filter.$or = [{ name: searchRegex }, { notes: searchRegex }];
  }

  const [routes, total] = await Promise.all([
    DeliveryRoute.find(filter)
      .populate('branchId', 'name code')
      .populate('tripId', 'tripReference status deliveryAgentId vehicleId')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    DeliveryRoute.countDocuments(filter),
  ]);

  return {
    routes: routes.map((r) => r.toJSON()),
    meta: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getRouteById(routeId, req) {
  const route = await DeliveryRoute.findById(routeId)
    .populate('branchId', 'name code')
    .populate({
      path: 'tripId',
      select: 'tripReference status deliveryAgentId vehicleId',
      populate: [
        {
          path: 'deliveryAgentId',
          select: 'employeeCode userId',
          populate: { path: 'userId', select: 'name' },
        },
        { path: 'vehicleId', select: 'registrationNumber type' },
      ],
    })
    .populate('stops.shipmentId', 'trackingNumber status recipient.name recipient.address');

  if (!route) {
    throw new AppError('Delivery route not found', 404, [], 'NOT_FOUND');
  }
  await assertRouteScope(route, req);

  return { route: route.toJSON() };
}

export async function createRoute(payload, req) {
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

  if (payload.tripId) {
    const trip = await DeliveryTrip.findOne({ _id: payload.tripId, companyId });
    if (!trip) {
      throw new AppError('Delivery trip not found in this company', 404, [], 'INVALID_TRIP');
    }
  }

  const stops = (payload.stops || []).map((st, idx) => ({
    ...st,
    sequence: idx + 1,
    status: 'Pending',
  }));

  const route = await DeliveryRoute.create({
    companyId,
    branchId: branch._id,
    tripId: payload.tripId || null,
    name: payload.name,
    stops,
    distanceSource: 'unavailable',
    notes: payload.notes || '',
    createdByUserId: req.user._id,
  });

  if (payload.tripId) {
    await DeliveryTrip.updateOne({ _id: payload.tripId }, { $set: { routeId: route._id } });
  }

  await recordActivity({
    companyId,
    actorUserId: req.user._id,
    actorRole: req.user.role,
    action: 'route.create',
    resourceType: 'DeliveryRoute',
    resourceId: route._id,
    req,
    metadata: { name: route.name, stopCount: stops.length },
  });

  return getRouteById(route._id, req);
}

export async function addStopToRoute(routeId, payload, req) {
  const route = await DeliveryRoute.findById(routeId);
  if (!route) {
    throw new AppError('Delivery route not found', 404, [], 'NOT_FOUND');
  }
  await assertRouteScope(route, req);

  let trackingNumber = payload.trackingNumber || '';
  if (payload.shipmentId) {
    const shipment = await Shipment.findOne({
      _id: payload.shipmentId,
      companyId: route.companyId,
    }).select('trackingNumber');
    if (!shipment) {
      throw new AppError('Shipment not found in this company', 404, [], 'INVALID_SHIPMENT');
    }
    trackingNumber = shipment.trackingNumber;
  }

  route.stops.push({
    sequence: route.stops.length + 1,
    shipmentId: payload.shipmentId || null,
    trackingNumber,
    recipientName: payload.recipientName || '',
    addressLabel: payload.addressLabel,
    coordinates: payload.coordinates,
    status: 'Pending',
    notes: payload.notes || '',
  });

  await route.save();
  return getRouteById(route._id, req);
}

export async function reorderRouteStops(routeId, stopIds, req) {
  const route = await DeliveryRoute.findById(routeId);
  if (!route) {
    throw new AppError('Delivery route not found', 404, [], 'NOT_FOUND');
  }
  await assertRouteScope(route, req);

  const existingMap = new Map(route.stops.map((s) => [String(s._id), s]));
  if (stopIds.length !== route.stops.length) {
    throw new AppError(
      'stopIds must include every stop in the route',
      400,
      [],
      'INVALID_STOP_ORDER'
    );
  }

  const reordered = [];
  for (let i = 0; i < stopIds.length; i += 1) {
    const stop = existingMap.get(String(stopIds[i]));
    if (!stop) {
      throw new AppError(`Stop '${stopIds[i]}' not found in route`, 400, [], 'INVALID_STOP_ID');
    }
    const plain = stop.toObject ? stop.toObject() : stop;
    reordered.push({ ...plain, sequence: i + 1 });
  }

  route.stops = reordered;
  await route.save();
  return getRouteById(route._id, req);
}

export async function updateRouteStopStatus(routeId, stopId, payload, req) {
  const route = await DeliveryRoute.findById(routeId);
  if (!route) {
    throw new AppError('Delivery route not found', 404, [], 'NOT_FOUND');
  }
  await assertRouteScope(route, req);

  const stop = route.stops.id(stopId);
  if (!stop) {
    throw new AppError('Route stop not found', 404, [], 'STOP_NOT_FOUND');
  }

  stop.status = payload.status;
  if (payload.notes !== undefined) stop.notes = payload.notes;
  if (payload.status === 'Arrived') stop.arrivedAt = new Date();
  if (['Completed', 'Failed', 'Skipped'].includes(payload.status)) {
    stop.completedAt = new Date();
  }

  await route.save();
  return getRouteById(route._id, req);
}
