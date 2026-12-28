const Activity = require("../models/Activity");
const User = require("../models/User");

/**
 * Record an activity-log entry.
 *
 * Never throws: logging must never break the request that triggered it.
 * The actor is stored as a snapshot ({ name, email }) taken either from the
 * caller (when the user object is already in hand) or from the database.
 */
async function record({ req, user, action, entity, entityId, description }) {
    try {
        let actor = user;

        if (!actor && req && req.user && req.user.id) {
            actor = await User.findById(req.user.id).select("name email instituteId").lean();
        }

        if (!actor) {
            return;
        }

        await Activity.create({
            action,
            entity,
            entityId: entityId ? String(entityId) : "",
            description,
            instituteId: actor.instituteId || (req && req.user ? req.user.instituteId : undefined) || undefined,
            user: {
                name: actor.name || "",
                email: actor.email || "",
            },
        });
    } catch (err) {
        console.warn(`[activity] could not record "${action}": ${err.message}`);
    }
}

module.exports = { record };
