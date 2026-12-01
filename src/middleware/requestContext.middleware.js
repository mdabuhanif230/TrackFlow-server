import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{8,64}$/;

export function requestContextMiddleware(req, res, next) {
  const incomingId = req.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && REQUEST_ID_REGEX.test(incomingId.trim())
      ? incomingId.trim()
      : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    if (env.isProd) {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      logger.info('http_request', {
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    }
  });

  if (env.REQUEST_TIMEOUT_MS > 0 && !env.isTest) {
    res.setTimeout(env.REQUEST_TIMEOUT_MS, () => {
      if (!res.headersSent) {
        logger.warn('Request timed out', {
          requestId,
          method: req.method,
          path: req.originalUrl,
          timeoutMs: env.REQUEST_TIMEOUT_MS,
        });
        res.status(504).json({
          success: false,
          message: 'Request timed out. Please try again.',
          errors: [],
        });
      }
    });
  }

  next();
}
