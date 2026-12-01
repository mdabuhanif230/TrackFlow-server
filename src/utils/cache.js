const store = new Map();

/**
 * Lightweight in-memory TTL cache for non-sensitive public catalog data only.
 * Never store tenant-private, financial, or permission-sensitive data here.
 */
export function getCachedValue(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedValue(key, value, ttlMs = 60 * 1000) {
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function invalidateCacheKey(key) {
  store.delete(key);
}

export function invalidateCachePrefix(prefix) {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}
