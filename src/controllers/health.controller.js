import mongoose from 'mongoose';
import { getDbStatus } from '../config/db.js';
import { sendError, sendSuccess } from '../utils/apiResponse.js';

export function getHealth(_req, res) {
  const dbStatus = getDbStatus();
  const isReady = mongoose.connection.readyState === 1;

  return sendSuccess(res, {
    statusCode: 200,
    message: 'TrackFlow API is healthy',
    data: {
      status: isReady ? 'ok' : 'degraded',
      database: dbStatus,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
}

export function getLiveness(_req, res) {
  return sendSuccess(res, {
    statusCode: 200,
    message: 'TrackFlow API is live',
    data: {
      status: 'alive',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
}

export async function getReadiness(_req, res) {
  const dbStatus = getDbStatus();
  if (mongoose.connection.readyState !== 1) {
    return sendError(res, {
      statusCode: 503,
      message: 'TrackFlow API is not ready',
      errors: [{ field: 'database', message: `Database status: ${dbStatus}` }],
    });
  }

  try {
    await mongoose.connection.db.admin().ping();
    return sendSuccess(res, {
      statusCode: 200,
      message: 'TrackFlow API is ready',
      data: {
        status: 'ready',
        database: dbStatus,
        timestamp: new Date().toISOString(),
      },
    });
  } catch {
    return sendError(res, {
      statusCode: 503,
      message: 'TrackFlow API database ping failed',
      errors: [{ field: 'database', message: 'Database ping failed' }],
    });
  }
}
