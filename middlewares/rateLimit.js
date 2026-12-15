/**
 * Small in-memory sliding-window rate limiter.
 *
 * Deliberately dependency-free: this app runs as a single process, so an
 * in-memory Map is enough. If the app is ever scaled to multiple instances,
 * swap this for a shared store (e.g. express-rate-limit with Redis).
 *
 * Counting starts at the first request in a window; when `max` is exceeded
 * the client receives 429 with a Retry-After header.
 */

const buckets = new Map();
const KEY_LIMIT = 5000; // sanity cap so the Map cannot grow unbounded

function rateLimit({
    windowMs = 15 * 60 * 1000,
    max = 10,
    keyGenerator,
    message = "Too many requests. Please try again later.",
} = {}) {
    if (!(windowMs > 0) || !(max > 0)) {
        // Disabled (for example AUTH_RATE_LIMIT_LOGIN_MAX=0 in tests).
        return (req, res, next) => next();
    }

    return (req, res, next) => {
        const now = Date.now();
        const key = keyGenerator ? keyGenerator(req) : req.ip || "unknown";

        let bucket = buckets.get(key);

        if (!bucket || now >= bucket.resetAt) {
            bucket = { count: 0, resetAt: now + windowMs };

            if (buckets.size >= KEY_LIMIT) {
                for (const [existingKey, existing] of buckets) {
                    if (now >= existing.resetAt) {
                        buckets.delete(existingKey);
                    }
                }
                if (buckets.size >= KEY_LIMIT) {
                    buckets.clear();
                }
            }

            buckets.set(key, bucket);
        }

        bucket.count += 1;

        if (bucket.count > max) {
            const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
            res.setHeader("Retry-After", String(retryAfterSeconds));
            return res.status(429).json({ message, code: "RATE_LIMITED" });
        }

        return next();
    };
}

// Periodic cleanup of expired buckets; unref() so it never keeps the process
// (or the test runner) alive.
const cleanupTimer = setInterval(() => {
    const now = Date.now();

    for (const [key, bucket] of buckets) {
        if (now >= bucket.resetAt) {
            buckets.delete(key);
        }
    }
}, 60 * 1000);

if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
}

module.exports = rateLimit;
