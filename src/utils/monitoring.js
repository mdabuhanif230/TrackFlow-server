import { env } from '../config/env.js';
import { logger, redactSensitive } from './logger.js';

/**
 * Lightweight monitoring abstraction.
 * If SENTRY_DSN is configured and a Sentry SDK is attached in production, events can be forwarded here
 * after sensitive field redaction. Otherwise logs structured alerts cleanly without leaking secrets.
 */
export function reportException(error, context = {}) {
  const safeContext = redactSensitive(context);
  logger.error('monitoring_exception', {
    message: error?.message || 'Unknown error',
    code: error?.code || error?.errorCode,
    monitoringProvider: env.SENTRY_DSN ? 'sentry_configured' : 'structured_stdout',
    context: safeContext,
  });
}
