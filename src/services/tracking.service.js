import { Shipment } from '../models/Shipment.model.js';
import { ShipmentEvent } from '../models/ShipmentEvent.model.js';
import { Company } from '../models/Company.model.js';
import { DeliveryAgent } from '../models/DeliveryAgent.model.js';
import { ROLES } from '../constants/roles.js';
import { TERMINAL_SHIPMENT_STATUSES } from '../constants/shipmentStatuses.js';
import { AppError } from '../utils/AppError.js';
import { runInTransaction } from '../utils/transaction.js';
import { assertShipmentScope } from './shipment.service.js';
import { recordActivity } from './activityLog.service.js';
import { emitToCompany, emitToShipment, emitToTracking } from './realtime.service.js';
import { notifyCompanyRoles } from './notification.service.js';

export async function getPublicTrackingInfo(trackingNumber) {
  const normalized = String(trackingNumber || '').trim().toUpperCase();
  const shipment = await Shipment.findOne({ trackingNumber: normalized }).select(
    'companyId trackingNumber status serviceType estimatedDeliveryAt deliveredAt sender.address.city sender.address.district recipient.address.city recipient.address.district lastKnownLocation createdAt updatedAt'
  );

  if (!shipment) {
    throw new AppError('Tracking number not found', 404, [], 'TRACKING_NOT_FOUND');
  }

  const [company, events] = await Promise.all([
    Company.findById(shipment.companyId).select('name settings.allowLiveTrackingMap'),
    ShipmentEvent.find({
      shipmentId: shipment._id,
      isPublicVisible: true,
    })
      .select('status title description locationLabel source isSimulatedLocation createdAt')
      .sort({ createdAt: -1 }),
  ]);

  const allowMap =
    Boolean(company?.settings?.allowLiveTrackingMap) && shipment.status === 'Out for Delivery';

  return {
    trackingNumber: shipment.trackingNumber,
    carrierName: company?.name || 'TrackFlow',
    status: shipment.status,
    serviceType: shipment.serviceType,
    estimatedDeliveryAt: shipment.estimatedDeliveryAt,
    deliveredAt: shipment.deliveredAt,
    originCity: shipment.sender?.address?.city || shipment.sender?.address?.district || 'Origin Hub',
    destinationCity:
      shipment.recipient?.address?.city || shipment.recipient?.address?.district || 'Destination',
    lastKnownLocation: {
      label: shipment.lastKnownLocation?.label || '',
      coordinates: allowMap ? shipment.lastKnownLocation?.coordinates : undefined,
      isSimulated: Boolean(shipment.lastKnownLocation?.isSimulated),
      updatedAt: shipment.lastKnownLocation?.updatedAt || shipment.updatedAt,
    },
    events: events.map((e) => ({
      _id: e._id,
      status: e.status,
      title: e.title,
      description: e.description,
      locationLabel: e.locationLabel,
      isSimulatedLocation: e.isSimulatedLocation,
      createdAt: e.createdAt,
    })),
  };
}

export async function getAuthenticatedTrackingInfo(trackingNumber, req) {
  const normalized = String(trackingNumber || '').trim().toUpperCase();
  const shipment = await Shipment.findOne({ trackingNumber: normalized })
    .populate('originBranchId', 'name code address.city')
    .populate('destinationBranchId', 'name code address.city')
    .populate('currentWarehouseId', 'name code address.city')
    .populate({
      path: 'assignedAgentId',
      select: 'employeeCode availabilityStatus locationSharingEnabled currentLocation userId',
      populate: { path: 'userId', select: 'name role' },
    })
    .populate('assignedVehicleId', 'registrationNumber type makeModel status');

  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'TRACKING_NOT_FOUND');
  }

  await assertShipmentScope(shipment, req);

  const isCustomer = req.user.role === ROLES.BUSINESS_CUSTOMER;
  const eventFilter = {
    companyId: shipment.companyId,
    shipmentId: shipment._id,
  };
  if (isCustomer) {
    eventFilter.isPublicVisible = true;
  }

  const events = await ShipmentEvent.find(eventFilter)
    .populate('actorUserId', 'name role')
    .sort({ createdAt: -1 });

  const json = shipment.toJSON();
  return {
    shipment: {
      _id: json._id,
      trackingNumber: json.trackingNumber,
      status: json.status,
      serviceType: json.serviceType,
      fulfillmentType: json.fulfillmentType,
      estimatedDeliveryAt: json.estimatedDeliveryAt,
      deliveredAt: json.deliveredAt,
      originBranch: json.originBranchId,
      destinationBranch: json.destinationBranchId,
      currentWarehouse: json.currentWarehouseId,
      originCity: json.sender?.address?.city || json.sender?.address?.district || 'Origin Hub',
      destinationCity:
        json.recipient?.address?.city || json.recipient?.address?.district || 'Destination',
      assignedAgent: isCustomer ? null : json.assignedAgentId,
      assignedVehicle: isCustomer ? null : json.assignedVehicleId,
      lastKnownLocation: json.lastKnownLocation,
      createdAt: json.createdAt,
      updatedAt: json.updatedAt,
    },
    events: events.map((e) => e.toJSON()),
  };
}

export async function updateShipmentLocation(trackingNumber, payload, req) {
  const normalized = String(trackingNumber || '').trim().toUpperCase();
  const shipment = await Shipment.findOne({ trackingNumber: normalized });

  if (!shipment) {
    throw new AppError('Shipment not found', 404, [], 'TRACKING_NOT_FOUND');
  }

  await assertShipmentScope(shipment, req);

  if (TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) {
    throw new AppError(
      `Cannot update location for a ${shipment.status} shipment`,
      409,
      [],
      'SHIPMENT_TERMINAL_STATE'
    );
  }

  const latitude = Number(payload.latitude);
  const longitude = Number(payload.longitude);
  const source =
    payload.source ||
    (req.user.role === ROLES.DELIVERY_AGENT ? 'agent_gps' : 'manual_dispatch');
  const isSimulated = source === 'dev_simulation' ? true : Boolean(payload.isSimulated);
  const locationLabel =
    payload.locationLabel ||
    shipment.lastKnownLocation?.label ||
    `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
  const now = new Date();

  let updatedAgent = null;

  await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    shipment.lastKnownLocation = {
      label: locationLabel,
      coordinates: [longitude, latitude],
      source,
      updatedByUserId: req.user._id,
      isSimulated,
      updatedAt: now,
    };

    await shipment.save(opts);

    if (req.user.role === ROLES.DELIVERY_AGENT) {
      updatedAgent = await DeliveryAgent.findOneAndUpdate(
        { companyId: shipment.companyId, userId: req.user._id },
        {
          $set: {
            currentLocation: {
              type: 'Point',
              coordinates: [longitude, latitude],
              updatedAt: now,
              isSimulated,
            },
          },
        },
        { new: true, ...opts }
      );
    } else if (shipment.assignedAgentId && source === 'agent_gps') {
      updatedAgent = await DeliveryAgent.findOneAndUpdate(
        { _id: shipment.assignedAgentId, companyId: shipment.companyId },
        {
          $set: {
            currentLocation: {
              type: 'Point',
              coordinates: [longitude, latitude],
              updatedAt: now,
              isSimulated,
            },
          },
        },
        { new: true, ...opts }
      );
    }

    await ShipmentEvent.create(
      [
        {
          companyId: shipment.companyId,
          shipmentId: shipment._id,
          trackingNumber: shipment.trackingNumber,
          previousStatus: shipment.status,
          status: shipment.status,
          title: isSimulated ? 'Simulated location update' : 'Location updated',
          description: payload.notes || `Location recorded via ${source.replace(/_/g, ' ')}`,
          locationLabel,
          coordinates: [longitude, latitude],
          source,
          isSimulatedLocation: isSimulated,
          isPublicVisible: true,
          actorUserId: req.user._id,
          warehouseId: shipment.currentWarehouseId || null,
          branchId: shipment.originBranchId || null,
        },
      ],
      opts
    );

    await recordActivity(
      {
        companyId: shipment.companyId,
        actorUserId: req.user._id,
        actorRole: req.user.role,
        action: 'shipment.location_update',
        resourceType: 'Shipment',
        resourceId: shipment._id,
        req,
        metadata: {
          trackingNumber: shipment.trackingNumber,
          latitude,
          longitude,
          source,
          isSimulated,
        },
      },
      session
    );
  });

  const internalLocationPayload = {
    shipmentId: String(shipment._id),
    trackingNumber: shipment.trackingNumber,
    status: shipment.status,
    lastKnownLocation: {
      label: locationLabel,
      coordinates: [longitude, latitude],
      source,
      isSimulated,
      updatedAt: now.toISOString(),
    },
  };

  emitToCompany(shipment.companyId, 'shipment:location_updated', internalLocationPayload);
  emitToShipment(shipment._id, 'shipment:location_updated', internalLocationPayload);

  const company = await Company.findById(shipment.companyId).select('settings.allowLiveTrackingMap');
  const allowPublicCoords =
    Boolean(company?.settings?.allowLiveTrackingMap) && shipment.status === 'Out for Delivery';

  emitToTracking(shipment.trackingNumber, 'shipment:location_updated', {
    trackingNumber: shipment.trackingNumber,
    status: shipment.status,
    lastKnownLocation: {
      label: locationLabel,
      coordinates: allowPublicCoords ? [longitude, latitude] : undefined,
      isSimulated,
      updatedAt: now.toISOString(),
    },
  });

  if (updatedAgent) {
    emitToCompany(shipment.companyId, 'delivery:agent_updated', {
      agentId: String(updatedAgent._id),
      userId: String(updatedAgent.userId),
      availabilityStatus: updatedAgent.availabilityStatus,
      currentLocation: updatedAgent.currentLocation,
    });
  }

  await notifyCompanyRoles({
    companyId: shipment.companyId,
    roles: [ROLES.COMPANY_ADMIN, ROLES.BRANCH_MANAGER],
    branchId: shipment.originBranchId || shipment.destinationBranchId,
    excludeUserId: req.user._id,
    type: 'shipment_location',
    title: `Location update: ${shipment.trackingNumber}`,
    message: `${shipment.trackingNumber} reported at ${locationLabel}${isSimulated ? ' (Simulated)' : ''}.`,
    severity: 'info',
    resourceType: 'Shipment',
    resourceId: shipment._id,
    dedupKey: `shipment_loc:${shipment._id}:${now.toISOString().slice(0, 16)}:${locationLabel}`,
    metadata: {
      trackingNumber: shipment.trackingNumber,
      source,
      isSimulated,
    },
  });

  return getAuthenticatedTrackingInfo(shipment.trackingNumber, req);
}
