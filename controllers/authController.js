const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");

const User = require("../models/User");
const config = require("../config");
const activity = require("../services/activity");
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

function signToken(user) {
    return jwt.sign(
        {
            id: user._id.toString(),
            role: user.role || "user",
        },
        config.jwt.secret,
        {
            expiresIn: config.jwt.expiresIn,
            algorithm: config.jwt.algorithm,
        }
    );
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
            token: signToken(user),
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

        await activity.record({
            user,
            action: "auth.login",
            entity: "user",
            entityId: user._id,
            description: `${user.name} logged in.`,
        });

        return res.status(200).json({
            message: "Login successful",
            token: signToken(user),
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

        await activity.record({
            user,
            action: "user.password_change",
            entity: "user",
            entityId: user._id,
            description: `${user.name} changed their password.`,
        });

        // Note: tokens stay valid until they expire - JWTs are stateless.
        return res.status(200).json({ message: "Password updated." });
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
    updateProfile,
    changePassword,
    listUsers,
    signToken,
    toPublicUser,
};
