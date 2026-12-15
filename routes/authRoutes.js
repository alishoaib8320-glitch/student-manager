const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");

const User = require("../models/User");
const config = require("../config");
const authMiddleware = require("../middlewares/authmiddleware");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
// bcrypt only hashes the first 72 bytes of a password; longer input would
// silently be truncated, so reject it instead of accepting something weaker.
const MAX_PASSWORD_BYTES = 72;

// Compared against when an email does not exist, so a failed login takes the
// same amount of time whether or not the account exists (avoids leaking which
// emails are registered). A null hash simply means the comparison is skipped.
const dummyHash = bcrypt
    .hash("timing-attack-placeholder", config.bcryptRounds)
    .catch(() => null);

function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function toPublicUser(user) {
    return {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
    };
}

function signToken(user) {
    return jwt.sign(
        {
            id: user._id.toString(),
            role: user.role,
        },
        config.jwt.secret,
        {
            expiresIn: config.jwt.expiresIn,
            algorithm: config.jwt.algorithm,
        }
    );
}

function validateRegistration(body) {
    const errors = [];
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";

    if (name.length < 2 || name.length > 80) {
        errors.push({ field: "name", message: "Name must be between 2 and 80 characters." });
    }

    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
        errors.push({ field: "email", message: "Enter a valid email address." });
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
        errors.push({
            field: "password",
            message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
        });
    } else if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
        errors.push({
            field: "password",
            message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes.`,
        });
    }

    return { errors, values: { name, email, password } };
}

// REGISTER
router.post("/register", async (req, res, next) => {
    try {
        const body = req.body || {};
        const { errors, values } = validateRegistration(body);

        if (errors.length > 0) {
            return res.status(400).json({
                message: "Please fix the highlighted fields.",
                errors,
            });
        }

        const existingUser = await User.exists({ email: values.email });

        if (existingUser) {
            return res.status(409).json({
                message: "Email is already registered",
                code: "EMAIL_TAKEN",
            });
        }

        const hashedPassword = await bcrypt.hash(values.password, config.bcryptRounds);

        const user = await User.create({
            name: values.name,
            email: values.email,
            password: hashedPassword,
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
            return res.status(409).json({
                message: "Email is already registered",
                code: "EMAIL_TAKEN",
            });
        }

        return next(err);
    }
});

// LOGIN
router.post("/login", async (req, res, next) => {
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

        if (!user) {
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

        return res.status(200).json({
            message: "Login successful",
            token: signToken(user),
            user: toPublicUser(user),
        });
    } catch (err) {
        return next(err);
    }
});

// CURRENT USER - lets the client confirm its token is still valid.
router.get("/me", authMiddleware, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.user.id)) {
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
});

module.exports = router;
