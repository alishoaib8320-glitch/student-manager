const mongoose = require("mongoose");

/**
 * Single-use, short-lived OAuth ticket bridging the provider callback redirect
 * and the SPA's POST /auth/oauth/exchange request.
 *
 * Persisted in MongoDB so exchanges succeed across Render instances or
 * restarts. Only SHA-256 hashes of the ticket and HttpOnly binding cookie
 * secret are stored, never the raw values.
 */
const oauthTicketSchema = new mongoose.Schema(
    {
        ticketHash: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        bindingHash: {
            type: String,
            required: true,
            trim: true,
        },

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        provider: {
            type: String,
            enum: ["google", "github"],
            required: true,
        },

        expiresAt: {
            type: Date,
            required: true,
        },

        createdAt: {
            type: Date,
            default: Date.now,
        },
    },
    { versionKey: false }
);

oauthTicketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("OAuthTicket", oauthTicketSchema);
