const mongoose = require("mongoose");

/**
 * One-time verification codes for password changes and password resets.
 *
 * Only the SHA-256/HMAC hash of the code is stored, so a database leak never
 * exposes usable codes. Codes are single-use (deleted on success), expire
 * quickly (TTL index lets MongoDB clean them up), and carry an attempt
 * counter so codes cannot be brute-forced online.
 */
const otpCodeSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            lowercase: true,
            trim: true,
            index: true,
        },
        purpose: {
            type: String,
            required: true,
            enum: ["password-change", "password-reset"],
        },
        codeHash: {
            type: String,
            required: true,
        },
        attempts: {
            type: Number,
            default: 0,
            min: 0,
        },
        expiresAt: {
            type: Date,
            required: true,
        },
    },
    { timestamps: true }
);

// MongoDB removes expired documents on its own (within ~60s of expiry).
otpCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Look up the newest active code for one account + purpose.
otpCodeSchema.index({ email: 1, purpose: 1, createdAt: -1 });

module.exports = mongoose.model("OtpCode", otpCodeSchema);
