const mongoose = require("mongoose");

/**
 * A tenant of the platform: one institute's users and students are isolated
 * from every other institute's. `code` is the invite code an institute admin
 * shares so new members can join this institute at registration.
 */
const instituteSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Institute name is required"],
            trim: true,
            maxlength: [120, "Institute name is too long"],
        },

        code: {
            type: String,
            required: [true, "Institute code is required"],
            unique: true,
            uppercase: true,
            trim: true,
            maxlength: [16, "Institute code is too long"],
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model("Institute", instituteSchema);
