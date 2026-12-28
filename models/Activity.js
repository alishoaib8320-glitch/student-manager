const mongoose = require("mongoose");

/**
 * Audit trail for important actions (logins, student CRUD, account changes).
 *
 * `user` is a snapshot of the actor at the time of the event, so the log
 * stays readable even if the account is later renamed or removed.
 */
const activitySchema = new mongoose.Schema(
    {
        action: {
            type: String,
            required: [true, "Action is required"],
            maxlength: 50,
            index: true,
        },

        entity: {
            type: String,
            enum: ["student", "user"],
            required: [true, "Entity is required"],
        },

        entityId: {
            type: String,
            default: "",
            maxlength: 40,
        },

        description: {
            type: String,
            required: [true, "Description is required"],
            maxlength: 300,
        },

        // Tenant scope: the actor's institute at the time of the event.
        instituteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Institute",
            index: true,
            default: null,
        },

        user: {
            name: { type: String, default: "", maxlength: 80 },
            email: { type: String, default: "", maxlength: 254 },
        },
    },
    { timestamps: true }
);

activitySchema.index({ createdAt: -1 });

module.exports = mongoose.model("Activity", activitySchema);
