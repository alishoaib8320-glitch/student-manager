/**
 * Minimal CORS support.
 *
 * Same-origin by default (no CORS headers at all), which is the correct and
 * secure setup when the SPA is served by this same Express server. Set
 * CLIENT_ORIGIN to a comma-separated list of allowed origins only when the
 * frontend runs on a different host in production.
 */

const DEFAULT_ALLOWED_HEADERS = "Content-Type, Authorization";
const DEFAULT_ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";

function cors(allowedOrigins = []) {
    const origins = Array.isArray(allowedOrigins)
        ? allowedOrigins.filter(Boolean)
        : [];

    return (req, res, next) => {
        const origin = req.headers.origin;

        if (origin && origins.includes(origin)) {
            res.setHeader("Access-Control-Allow-Origin", origin);
            res.setHeader("Vary", "Origin");
            res.setHeader("Access-Control-Allow-Headers", DEFAULT_ALLOWED_HEADERS);
            res.setHeader("Access-Control-Allow-Methods", DEFAULT_ALLOWED_METHODS);
            res.setHeader("Access-Control-Max-Age", "600");
        }

        if (req.method === "OPTIONS") {
            return res.status(204).end();
        }

        return next();
    };
}

module.exports = cors;
