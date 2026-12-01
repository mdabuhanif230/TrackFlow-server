import { z } from 'zod';

export const LOCATION_SOURCES = [
  'agent_gps',
  'manual_dispatch',
  'warehouse_scan',
  'dev_simulation',
];

export const updateTrackingLocationBodySchema = z
  .object({
    latitude: z.coerce
      .number()
      .min(-90, 'Latitude must be between -90 and 90')
      .max(90, 'Latitude must be between -90 and 90'),
    longitude: z.coerce
      .number()
      .min(-180, 'Longitude must be between -180 and 180')
      .max(180, 'Longitude must be between -180 and 180'),
    locationLabel: z.string().trim().min(2).max(150).optional(),
    source: z.enum(LOCATION_SOURCES).optional(),
    isSimulated: z.boolean().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();
