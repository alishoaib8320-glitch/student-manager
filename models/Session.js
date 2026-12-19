const mongoose = require("mongoose");

/**
 * Server-side record for one issued JWT session.
 *
 * The JWT carries a random session id (`sid`); only its SHA-256 hash is
 * stored here, never the raw token or session id. Revoking a session sets
 * `revokedAt`; the TTL index on `expiresAt` deletes the record once the
 * underlying JWT would have expired anyway.
 */
const sessionSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        tokenHash: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        expiresAt: {
            type: Date,
            required: true,
        },

        revokedAt: {
            type: Date,
            default: null,
        },

        createdAt: {
            type: Date,
            default: Date.now,
        },
    },
    { versionKey: false }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ user: 1, revokedAt: 1, expiresAt: 1 });

module.exports = mongoose.model("Session", sessionSchema);
