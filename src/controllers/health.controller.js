import { getDbStatus } from '../config/db.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function getHealth(_req, res) {
  return sendSuccess(res, {
    statusCode: 200,
    message: 'TrackFlow API is healthy',
    data: {
      status: 'ok',
      database: getDbStatus(),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
}
