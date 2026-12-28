const jwt = require("jsonwebtoken");
const config = require("../config");
const User = require("../models/User");
const Session = require("../models/Session");
const { hashSessionId } = require("../utils/sessionToken");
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

function unauthorized(res, message, code) {
    return res.status(401).json({ message, code });
}

function isUsableSessionId(value) {
    return typeof value === "string" && value.length >= 32 && value.length <= 128;
}

/**
 * Authenticate a request against both the JWT and its server-side Session
 * record. A token is only accepted when:
 *  - the signature is valid and the token has not expired,
 *  - it carries a session id whose record exists, is unrevoked and unexpired,
 *  - the account still exists and is not disabled.
 * The role exposed downstream always comes from the database, never from the
 * (possibly stale) role claim inside the token.
 */
const authMiddleware = async (req, res, next) => {
    const token = getBearerToken(req);

    if (!token) {
        return unauthorized(res, "Authentication required. Send a Bearer token.", "AUTH_REQUIRED");
    }

    let decoded;
    try {
        decoded = jwt.verify(token, config.jwt.secret, {
            algorithms: [config.jwt.algorithm],
        });
    } catch (err) {
        if (err instanceof jwt.TokenExpiredError) {
            return unauthorized(res, "Session expired. Please log in again.", "TOKEN_EXPIRED");
        }
        return unauthorized(res, "Invalid token.", "TOKEN_INVALID");
    }

    if (!decoded || typeof decoded !== "object" || !isValidObjectId(decoded.id)) {
        return unauthorized(res, "Invalid token.", "TOKEN_INVALID");
    }

    if (!isUsableSessionId(decoded.sid)) {
        return unauthorized(res, "Session has ended. Please log in again.", "TOKEN_REVOKED");
    }

    try {
        const [session, account] = await Promise.all([
            Session.findOne({ tokenHash: hashSessionId(decoded.sid) })
                .select("_id user expiresAt revokedAt")
                .lean(),
            User.findById(decoded.id).select("role disabledAt instituteId").lean(),
        ]);

        if (!account) {
            return unauthorized(res, "This account no longer exists.", "USER_NOT_FOUND");
        }

        if (account.disabledAt) {
            return unauthorized(res, "This account has been disabled.", "ACCOUNT_DISABLED");
        }

        if (!session || session.revokedAt || String(session.user) !== String(decoded.id)) {
            return unauthorized(res, "Session has ended. Please log in again.", "TOKEN_REVOKED");
        }

        if (!session.expiresAt || session.expiresAt <= new Date()) {
            return unauthorized(res, "Session expired. Please log in again.", "TOKEN_EXPIRED");
        }

        req.user = {
            id: decoded.id,
            role: account.role || "user",
            instituteId: account.instituteId ? String(account.instituteId) : null,
            sessionId: session._id.toString(),
        };

        return next();
    } catch (err) {
        return next(err);
    }
};

/**
 * Relaxed authentication for POST /auth/logout only. The signature must be
 * valid, but expiration is ignored and an already-revoked/missing session is
 * tolerated, so logout is idempotent and works without asking for the
 * password again. The resolved session (if any) always belongs to the token
 * holder; nothing in the request body can select another user's session.
 */
const logoutAuth = async (req, res, next) => {
    const token = getBearerToken(req);

    if (!token) {
        return unauthorized(res, "Authentication required. Send a Bearer token.", "AUTH_REQUIRED");
    }

    let decoded;
    try {
        decoded = jwt.verify(token, config.jwt.secret, {
            algorithms: [config.jwt.algorithm],
            ignoreExpiration: true,
        });
    } catch (err) {
        return unauthorized(res, "Invalid token.", "TOKEN_INVALID");
    }

    if (!decoded || typeof decoded !== "object" || !isValidObjectId(decoded.id)) {
        return unauthorized(res, "Invalid token.", "TOKEN_INVALID");
    }

    req.user = {
        id: decoded.id,
        role: decoded.role || "user",
        sessionId: null,
    };

    try {
        if (isUsableSessionId(decoded.sid)) {
            const session = await Session.findOne({ tokenHash: hashSessionId(decoded.sid) })
                .select("_id user")
                .lean();
            if (session && String(session.user) === String(decoded.id)) {
                req.user.sessionId = session._id.toString();
            }
        }
        return next();
    } catch (err) {
        return next(err);
    }
};

module.exports = authMiddleware;
module.exports.getBearerToken = getBearerToken;
module.exports.logoutAuth = logoutAuth;
