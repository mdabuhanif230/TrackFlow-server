import { Shipment } from '../models/Shipment.model.js';
import { ShipmentEvent } from '../models/ShipmentEvent.model.js';
import { Company } from '../models/Company.model.js';
import { AppError } from '../utils/AppError.js';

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
      .select('status title description locationLabel isSimulatedLocation createdAt')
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
