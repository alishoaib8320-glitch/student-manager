const jwt = require("jsonwebtoken");
const config = require("../config");
const { isValidObjectId } = require("../utils/validation");

const AUTH_HEADER_PATTERN = /^Bearer\s+(\S+)$/i;

/**
 * Extract a bearer token from the Authorization header.
 * Returns null for a missing header, the wrong scheme (Basic, etc.),
 * or a malformed value.
 */
function getBearerToken(req) {
    const header = req.headers.authorization;

    if (typeof header !== "string") {
        return null;
    }

    const match = header.trim().match(AUTH_HEADER_PATTERN);
    return match ? match[1] : null;
}

const authMiddleware = (req, res, next) => {
    const token = getBearerToken(req);

    if (!token) {
        return res.status(401).json({
            message: "Authentication required. Send a Bearer token.",
            code: "AUTH_REQUIRED",
        });
    }

    try {
        const decoded = jwt.verify(token, config.jwt.secret, {
            algorithms: [config.jwt.algorithm],
        });

        if (!decoded || typeof decoded !== "object" || !isValidObjectId(decoded.id)) {
            return res.status(401).json({
                message: "Invalid token.",
                code: "TOKEN_INVALID",
            });
        }

        req.user = {
            id: decoded.id,
            role: decoded.role || "user",
        };

        return next();
    } catch (err) {
        if (err instanceof jwt.TokenExpiredError) {
            return res.status(401).json({
                message: "Session expired. Please log in again.",
                code: "TOKEN_EXPIRED",
            });
        }

        return res.status(401).json({
            message: "Invalid token.",
            code: "TOKEN_INVALID",
        });
    }
};

module.exports = authMiddleware;
