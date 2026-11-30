/**
 * Recursively strip keys starting with `$` or containing `.` to mitigate NoSQL operator injection.
 */
export function sanitizeNoSqlPayload(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeNoSqlPayload);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = sanitizeNoSqlPayload(val);
    }
    return clean;
  }
  return value;
}

export function escapeRegExp(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
