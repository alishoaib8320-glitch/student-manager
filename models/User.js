const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Name is required"],
            trim: true,
            minlength: [2, "Name must be at least 2 characters"],
            maxlength: [80, "Name must be at most 80 characters"],
        },

        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: [254, "Email is too long"],
        },

        // OAuth-only accounts have no local password. For accounts with a
        // password, select:false prevents its hash leaking from queries.
        password: {
            type: String,
            required: false,
            select: false,
        },

        authProviders: {
            type: [String],
            enum: ["password", "google", "github"],
            default: ["password"],
        },

        googleId: {
            type: String,
            select: false,
            unique: true,
            sparse: true,
        },

        githubId: {
            type: String,
            select: false,
            unique: true,
            sparse: true,
        },

        role: {
            type: String,
            enum: ["user", "admin", "faculty", "student"],
            default: "user",
        },

        // The institute this account belongs to. Every student/activity query
        // is scoped by it, so institutes never see each other's data. Null
        // only for pre-migration legacy accounts (see migrate-institutes).
        instituteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Institute",
            index: true,
            default: null,
        },

        // Set (to a date) to disable an account without deleting it. The
        // auth middleware rejects tokens for disabled accounts on every
        // request, so existing sessions stop working immediately.
        disabledAt: {
            type: Date,
            default: null,
        },

        // Failed login attempt counter for brute-force protection.
        // Reset to 0 on successful login or password change/reset.
        failedLoginAttempts: {
            type: Number,
            default: 0,
            min: 0,
        },

        // Lockout timestamp: account cannot log in until this date passes.
        lockoutUntil: {
            type: Date,
            default: null,
        },

        // Pending email change: new email awaiting confirmation via OTP code.
        pendingEmail: {
            type: String,
            lowercase: true,
            trim: true,
            default: null,
        },

        // OTP code for confirming the pending email change.
        emailChangeCode: {
            type: String,
            default: null,
        },

        // Expiry for the email change confirmation code.
        emailChangeCodeExpires: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model("User", UserSchema);
