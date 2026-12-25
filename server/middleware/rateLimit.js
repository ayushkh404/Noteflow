/**
 * Lightweight, dependency-free in-memory rate limiter for Express routes.
 * Helps protect OTP and authentication endpoints from brute-force or email spam.
 */
function createRateLimiter({ windowMs, maxRequests, message }) {
  const buckets = new Map();

  // Periodically prune stale entries so memory stays small
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt) {
        buckets.delete(key);
      }
    }
  }, Math.min(windowMs, 5 * 60 * 1000));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    let entry = buckets.get(key);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 1, resetAt: now + windowMs };
      buckets.set(key, entry);
      return next();
    }

    entry.count += 1;

    if (entry.count > maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: message || 'Too many requests. Please wait a moment and try again.',
        retryAfterSeconds,
      });
    }

    next();
  };
}

module.exports = { createRateLimiter };
