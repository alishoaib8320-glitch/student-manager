/**
 * Role authorization backed by the current User record (not just the role
 * snapshot inside a still-valid JWT). This makes promotions/demotions take
 * effect immediately and also rejects deleted accounts.
 *
 * Call with a role name (e.g. requireRole("admin")) to gate a route, or with
 * no argument to only refresh req.user.role from the database.
 */
const User = require("../models/User");
const { isValidObjectId } = require("../utils/validation");

function requireRole(role) {
    return async (req, res, next) => {
        if (!req.user || !isValidObjectId(req.user.id)) {
            return res.status(401).json({
                message: "Authentication required.",
                code: "AUTH_REQUIRED",
            });
        }

        try {
            const actor = await User.findById(req.user.id).select("role").lean();
            if (!actor) {
                return res.status(401).json({
                    message: "This account no longer exists.",
                    code: "USER_NOT_FOUND",
                });
            }

            const currentRole = actor.role || "user";
            req.user.role = currentRole;
            if (role && currentRole !== role) {
                return res.status(403).json({
                    message: "You do not have permission to perform this action.",
                    code: "FORBIDDEN",
                });
            }

            return next();
        } catch (err) {
            return next(err);
        }
    };
}

module.exports = requireRole;
