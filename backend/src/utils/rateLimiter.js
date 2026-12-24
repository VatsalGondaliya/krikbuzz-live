/**
 * In-memory sliding-window rate limiter.
 * Interface matches a Redis ZSET limiter so Redis can be swapped in later.
 */
const buckets = new Map();

// Periodically evict stale keys to keep memory bounded
const CLEANUP_INTERVAL_MS = 60_000;
const cleanupTimer = setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [key, timestamps] of buckets.entries()) {
    const active = timestamps.filter((t) => t > cutoff);
    if (active.length === 0) {
      buckets.delete(key);
    } else {
      buckets.set(key, active);
    }
  }
}, CLEANUP_INTERVAL_MS);
if (typeof cleanupTimer.unref === "function") {
  cleanupTimer.unref();
}

export function checkRateLimit(key, maxRequests = 5, windowMs = 10_000) {
  const now = Date.now();
  const windowStart = now - windowMs;
  const existing = buckets.get(key) || [];
  const active = existing.filter((ts) => ts > windowStart);

  if (active.length >= maxRequests) {
    buckets.set(key, active);
    const oldest = active[0];
    const retryAfterMs = Math.max(1, windowMs - (now - oldest));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  active.push(now);
  buckets.set(key, active);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - active.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimiter() {
  buckets.clear();
}
