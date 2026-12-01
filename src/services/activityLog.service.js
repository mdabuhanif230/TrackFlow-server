import { ActivityLog } from '../models/ActivityLog.model.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'refreshtoken',
  'authorization',
  'cookie',
  'secret',
]);

function redactMetadata(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redactMetadata);

  const sanitized = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      sanitized[k] = '[REDACTED]';
    } else {
      sanitized[k] = redactMetadata(v);
    }
  }
  return sanitized;
}

export async function recordActivity(
  {
    companyId = null,
    actorUserId,
    actorRole,
    action,
    resourceType,
    resourceId = null,
    req = null,
    metadata = {},
  },
  session = null
) {
  if (!actorUserId || !actorRole) return null;

  const doc = {
    companyId: companyId || null,
    actorUserId,
    actorRole,
    action,
    resourceType,
    resourceId,
    ipAddress: req?.ip || 'unknown',
    userAgent: String(req?.get?.('user-agent') || 'unknown').slice(0, 200),
    metadata: redactMetadata(metadata),
  };

  if (session) {
    const [created] = await ActivityLog.create([doc], { session });
    return created;
  }
  return ActivityLog.create(doc);
}
