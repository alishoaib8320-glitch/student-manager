/**
 * Role-based authorization. Roles come from the User schema
 * ("user" | "admin") and are embedded in the JWT by the auth middleware.
 */
function requireRole(role) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                message: "Authentication required.",
                code: "AUTH_REQUIRED",
            });
        }

        if (req.user.role !== role) {
            return res.status(403).json({
                message: "You do not have permission to perform this action.",
                code: "FORBIDDEN",
            });
        }

        return next();
    };
}

module.exports = requireRole;
