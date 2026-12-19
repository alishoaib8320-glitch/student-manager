const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");

const User = require("../models/User");
const Session = require("../models/Session");
const config = require("../config");
const activity = require("../services/activity");
const { createSessionId, hashSessionId } = require("../utils/sessionToken");
const {
    normalizeEmail,
    validateRegistration,
    validateProfile,
    validatePasswordChange,
    isValidObjectId,
} = require("../utils/validation");

// Compared against when an email does not exist, so a failed login takes the
// same amount of time whether or not the account exists (avoids leaking which
// emails are registered). A null hash simply means the comparison is skipped.
const dummyHash = bcrypt
    .hash("timing-attack-placeholder", config.bcryptRounds)
    .catch(() => null);

function toPublicUser(user) {
    const authProviders = Array.isArray(user.authProviders) && user.authProviders.length
        ? user.authProviders
        : ["password"];

    return {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role || "user",
        authProviders,
        hasPassword: authProviders.includes("password"),
        createdAt: user.createdAt,
    };
}

/**
 * Issue a JWT backed by a server-side Session record. The token carries a
 * random session id (`sid`); only its SHA-256 hash is stored, so logout can
 * revoke this exact session in the database even though JWTs are otherwise
 * stateless. The session expires together with the JWT (TTL-indexed).
 */
async function signToken(user) {
    const sessionId = createSessionId();
    const token = jwt.sign(
        {
            id: user._id.toString(),
            role: user.role || "user",
            sid: sessionId,
        },
        config.jwt.secret,
        {
            expiresIn: config.jwt.expiresIn,
            algorithm: config.jwt.algorithm,
        }
    );

    const decoded = jwt.decode(token);
    const expiresAt = decoded && decoded.exp
        ? new Date(decoded.exp * 1000)
        : new Date(Date.now() + 60 * 60 * 1000);

    await Session.create({
        user: user._id,
        tokenHash: hashSessionId(sessionId),
        expiresAt,
    });

    return token;
}

function validationError(res, errors) {
    return res.status(400).json({
        message: "Please fix the highlighted fields.",
        errors,
    });
}

function emailTaken(res) {
    return res.status(409).json({
        message: "Email is already registered",
        code: "EMAIL_TAKEN",
    });
}

// REGISTER --------------------------------------------------------------
async function register(req, res, next) {
    try {
        const { errors, values } = validateRegistration(req.body);

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        const existingUser = await User.exists({ email: values.email });

        if (existingUser) {
            return emailTaken(res);
        }

        const hashedPassword = await bcrypt.hash(values.password, config.bcryptRounds);

        // Only name/email/password are ever taken from the request, so a
        // client cannot register itself with role: "admin".
        const user = await User.create({
            name: values.name,
            email: values.email,
            password: hashedPassword,
        });

        await activity.record({
            user,
            action: "auth.register",
            entity: "user",
            entityId: user._id,
            description: `${user.name} created an account.`,
        });

        return res.status(201).json({
            message: "User registered successfully",
            token: await signToken(user),
            user: toPublicUser(user),
        });
    } catch (err) {
        // Two simultaneous registrations can pass the exists() check; the
        // unique index is what actually protects us. Map that to a 409.
        if (err && err.code === 11000) {
            return emailTaken(res);
        }

        return next(err);
    }
}

// LOGIN -----------------------------------------------------------------
async function login(req, res, next) {
    try {
        const body = req.body || {};
        const email = normalizeEmail(body.email);
        const password = typeof body.password === "string" ? body.password : "";

        if (!email || !password) {
            return res.status(400).json({
                message: "Email and password are required",
            });
        }

        // password is select:false in the schema, so ask for it explicitly.
        const user = await User.findOne({ email }).select("+password");

        if (!user || !user.password) {
            // OAuth-only accounts deliberately have no local password. Use
            // the same dummy hash as unknown emails to avoid account probing.
            const hash = await dummyHash;

            if (hash) {
                await bcrypt.compare(password, hash);
            }

            return res.status(401).json({
                message: "Invalid email or password",
            });
        }

        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            return res.status(401).json({
                message: "Invalid email or password",
            });
        }

        if (user.disabledAt) {
            return res.status(401).json({
                message: "This account has been disabled.",
                code: "ACCOUNT_DISABLED",
            });
        }

        await activity.record({
            user,
            action: "auth.login",
            entity: "user",
            entityId: user._id,
            description: `${user.name} logged in.`,
        });

        return res.status(200).json({
            message: "Login successful",
            token: await signToken(user),
            user: toPublicUser(user),
        });
    } catch (err) {
        return next(err);
    }
}

// CURRENT USER ----------------------------------------------------------
async function me(req, res, next) {
    try {
        if (!isValidObjectId(req.user.id)) {
            return res.status(401).json({
                message: "Invalid token.",
                code: "TOKEN_INVALID",
            });
        }

        const user = await User.findById(req.user.id);

        if (!user) {
            return res.status(401).json({
                message: "This account no longer exists.",
                code: "USER_NOT_FOUND",
            });
        }

        return res.status(200).json({ user: toPublicUser(user) });
    } catch (err) {
        return next(err);
    }
}

// PROFILE UPDATE --------------------------------------------------------
async function updateProfile(req, res, next) {
    try {
        const { errors, data } = validateProfile(req.body);

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        if (!isValidObjectId(req.user.id)) {
            return res.status(401).json({ message: "Invalid token.", code: "TOKEN_INVALID" });
        }

        const user = await User.findById(req.user.id);

        if (!user) {
            return res.status(401).json({
                message: "This account no longer exists.",
                code: "USER_NOT_FOUND",
            });
        }

        if (data.email && data.email !== user.email) {
            const existing = await User.exists({ email: data.email });

            if (existing) {
                return emailTaken(res);
            }
        }

        if (data.name !== undefined) {
            user.name = data.name;
        }
        if (data.email !== undefined) {
            user.email = data.email;
        }

        try {
            await user.save();
        } catch (err) {
            if (err && err.code === 11000) {
                return emailTaken(res);
            }
            throw err;
        }

        await activity.record({
            user,
            action: "user.profile_update",
            entity: "user",
            entityId: user._id,
            description: `${user.name} updated their profile.`,
        });

        return res.status(200).json({
            message: "Profile updated.",
            user: toPublicUser(user),
        });
    } catch (err) {
        return next(err);
    }
}

// PASSWORD CHANGE -------------------------------------------------------
async function changePassword(req, res, next) {
    try {
        const { errors, values } = validatePasswordChange(req.body);

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        if (!isValidObjectId(req.user.id)) {
            return res.status(401).json({ message: "Invalid token.", code: "TOKEN_INVALID" });
        }

        const user = await User.findById(req.user.id).select("+password");

        if (!user) {
            return res.status(401).json({
                message: "This account no longer exists.",
                code: "USER_NOT_FOUND",
            });
        }

        if (!user.password) {
            return res.status(409).json({
                message: "This account uses Google or GitHub sign-in and has no password to change.",
                code: "PASSWORD_NOT_SET",
            });
        }

        const isMatch = await bcrypt.compare(values.currentPassword, user.password);

        if (!isMatch) {
            return res.status(401).json({
                message: "Current password is incorrect",
                code: "BAD_PASSWORD",
            });
        }

        user.password = await bcrypt.hash(values.newPassword, config.bcryptRounds);
        await user.save();

        // Revoke every other session for this account; the session that made
        // this request stays signed in.
        const otherSessions = { user: user._id, revokedAt: null };
        if (req.user && req.user.sessionId) {
            otherSessions._id = { $ne: req.user.sessionId };
        }
        await Session.updateMany(otherSessions, { $set: { revokedAt: new Date() } });

        await activity.record({
            user,
            action: "user.password_change",
            entity: "user",
            entityId: user._id,
            description: `${user.name} changed their password.`,
        });

        return res.status(200).json({ message: "Password updated." });
    } catch (err) {
        return next(err);
    }
}

// LOGOUT (current session) ----------------------------------------------
// Reached via logoutAuth, which verifies the JWT signature but tolerates an
// already-expired or already-revoked session so logout is idempotent and
// never asks for the password again. Only the caller's own session (taken
// from the verified token) is revoked; any ids in the request body are
// ignored, so nobody can revoke another user's session.
async function logout(req, res, next) {
    try {
        if (req.user && req.user.sessionId) {
            await Session.updateOne(
                { _id: req.user.sessionId, revokedAt: null },
                { $set: { revokedAt: new Date() } }
            );
        }

        const actor = req.user && req.user.id
            ? await User.findById(req.user.id).select("name email").lean()
            : null;
        await activity.record({
            user: actor,
            action: "auth.logout",
            entity: "user",
            entityId: req.user.id,
            description: actor ? `${actor.name} logged out.` : "User logged out.",
        });

        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ message: "Logged out successfully" });
    } catch (err) {
        return next(err);
    }
}

// LOGOUT FROM ALL SESSIONS ----------------------------------------------
// Revokes every session belonging to the signed-in user (and nobody else).
async function logoutAll(req, res, next) {
    try {
        await Session.updateMany(
            { user: req.user.id, revokedAt: null },
            { $set: { revokedAt: new Date() } }
        );

        const actor = await User.findById(req.user.id).select("name email").lean();
        await activity.record({
            user: actor,
            action: "auth.logout_all",
            entity: "user",
            entityId: req.user.id,
            description: actor ? `${actor.name} logged out from all sessions.` : "User logged out from all sessions.",
        });

        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ message: "Logged out from all sessions" });
    } catch (err) {
        return next(err);
    }
}

// LIST USERS (admin only) ----------------------------------------------
async function listUsers(req, res, next) {
    try {
        const users = await User.find()
            .select("name email role createdAt")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            users: users.map((user) => ({
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                role: user.role || "user",
                createdAt: user.createdAt,
            })),
        });
    } catch (err) {
        return next(err);
    }
}

module.exports = {
    register,
    login,
    me,
    logout,
    logoutAll,
    updateProfile,
    changePassword,
    listUsers,
    signToken,
    toPublicUser,
};
