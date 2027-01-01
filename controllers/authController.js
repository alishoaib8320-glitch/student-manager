const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");

const User = require("../models/User");
const Session = require("../models/Session");
const OtpCode = require("../models/OtpCode");
const Institute = require("../models/Institute");
const config = require("../config");
const activity = require("../services/activity");
const mailer = require("../services/mailer");
const { createSessionId, hashSessionId } = require("../utils/sessionToken");
const { generateOtpCode, hashOtpCode, otpCodeMatches } = require("../utils/otp");
const {
    EMAIL_PATTERN,
    normalizeEmail,
    validateRegistration,
    validateProfile,
    validateOtpPassword,
    validateEmailChange,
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
        instituteId: user.instituteId ? user.instituteId.toString() : null,
        authProviders,
        hasPassword: authProviders.includes("password"),
        createdAt: user.createdAt,
    };
}

const INSTITUTE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateInstituteCode() {
    return Array.from(
        { length: 8 },
        () => INSTITUTE_CODE_ALPHABET[crypto.randomInt(INSTITUTE_CODE_ALPHABET.length)]
    ).join("");
}

async function createInstituteWithRetry(name, createdBy = null) {
    let lastErr = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
            return await Institute.create({ name, code: generateInstituteCode(), createdBy });
        } catch (err) {
            if (!err || err.code !== 11000) throw err;
            lastErr = err;
        }
    }
    throw lastErr || new Error("Could not allocate an institute code.");
}

/**
 * Public user plus institute display fields. The invite code is only exposed
 * to institute admins (they are the ones who share it with new members).
 */
async function toPublicUserWithInstitute(user) {
    const pub = toPublicUser(user);
    pub.instituteName = null;
    pub.instituteCode = null;

    if (user.instituteId) {
        const institute = await Institute.findById(user.instituteId).select("name code").lean();
        if (institute) {
            pub.instituteName = institute.name;
            if (user.role === "admin") {
                pub.instituteCode = institute.code;
            }
        }
    }

    return pub;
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
// Self-service multi-tenancy: the registrant either creates a new institute
// (and becomes its admin) or joins an existing one with its invite code (as
// a member). A request can never choose its own role or institute id.
async function register(req, res, next) {
    let createdInstitute = null;
    try {
        const { errors, values } = validateRegistration(req.body);

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        const body = req.body && typeof req.body === "object" ? req.body : {};
        const modeInput = typeof body.instituteMode === "string" ? body.instituteMode.trim().toLowerCase() : "";
        const inviteCode = typeof body.inviteCode === "string" ? body.inviteCode.trim().toUpperCase() : "";
        const instituteName = typeof body.instituteName === "string" ? body.instituteName.trim() : "";
        const mode = modeInput === "join" || (!modeInput && inviteCode) ? "join" : "create";

        const instituteErrors = [];
        if (mode === "join" && !inviteCode) {
            instituteErrors.push({ field: "inviteCode", message: "Enter your institute invite code." });
        }
        if (mode === "create" && instituteName && (instituteName.length < 2 || instituteName.length > 120)) {
            instituteErrors.push({ field: "instituteName", message: "Institute name must be 2–120 characters." });
        }
        if (instituteErrors.length > 0) {
            return validationError(res, instituteErrors);
        }

        const existingUser = await User.exists({ email: values.email });

        if (existingUser) {
            return emailTaken(res);
        }

        let institute;
        let role = "user";

        if (mode === "join") {
            institute = await Institute.findOne({ code: inviteCode });
            if (!institute) {
                return validationError(res, [
                    { field: "inviteCode", message: "No institute found with that code. Check it and try again." },
                ]);
            }
        } else {
            institute = await createInstituteWithRetry(instituteName || `${values.name} Institute`, null);
            createdInstitute = institute;
            role = "admin";
        }

        const hashedPassword = await bcrypt.hash(values.password, config.bcryptRounds);

        let user;
        try {
            user = await User.create({
                name: values.name,
                email: values.email,
                password: hashedPassword,
                role,
                instituteId: institute._id,
            });
        } catch (err) {
            // Do not leave an empty institute behind if the account failed.
            if (createdInstitute) {
                await Institute.deleteOne({ _id: createdInstitute._id }).catch(() => {});
            }
            throw err;
        }

        if (createdInstitute) {
            await Institute.updateOne({ _id: institute._id }, { $set: { createdBy: user._id } });
        }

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
            user: await toPublicUserWithInstitute(user),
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
const LOGIN_LOCKOUT_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MINUTES = 15;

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
        // Also load failedLoginAttempts and lockoutUntil for lockout checks.
        // `+password` opts the normally-hidden hash back in without switching
        // to an inclusion projection; profile, role and institute fields must
        // remain available for the response and institute-scoped activity log.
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

        // Lockout check: reject if lockoutUntil is in the future.
        if (user.lockoutUntil && user.lockoutUntil > new Date()) {
            return res.status(401).json({
                message:
                    "Account temporarily locked due to too many failed attempts. Please try again later.",
                code: "ACCOUNT_LOCKED",
            });
        }

        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            // Increment failed attempts and lock out if threshold reached.
            user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
            if (user.failedLoginAttempts >= LOGIN_LOCKOUT_ATTEMPTS) {
                user.lockoutUntil = new Date(
                    Date.now() + LOGIN_LOCKOUT_MINUTES * 60 * 1000
                );
            }
            await user.save();

            return res.status(401).json({
                message: "Invalid email or password",
            });
        }

        // Successful login: reset failed attempts and lockout.
        if (user.failedLoginAttempts || user.lockoutUntil) {
            user.failedLoginAttempts = 0;
            user.lockoutUntil = null;
            await user.save();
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
            user: await toPublicUserWithInstitute(user),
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

        return res.status(200).json({ user: await toPublicUserWithInstitute(user) });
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

        // Name change is applied immediately.
        if (data.name !== undefined) {
            user.name = data.name;
        }

        // Email change: send a confirmation code to the new address and wait
        // for verification before applying. Prevents session hijacking via
        // email swap.
        if (data.email !== undefined && data.email !== user.email) {
            const existing = await User.exists({ email: data.email });

            if (existing) {
                return emailTaken(res);
            }

            const code = generateOtpCode();
            user.pendingEmail = data.email;
            user.emailChangeCode = hashOtpCode(data.email, "email-change", code);
            user.emailChangeCodeExpires = new Date(
                Date.now() + config.otp.ttlMinutes * 60 * 1000
            );
            await user.save();

            if (mailer.isConfigured()) {
                await mailer.sendOtpEmail({
                    to: data.email,
                    name: user.name,
                    code,
                    purpose: "password-change",
                });
            } else if (!config.isProduction) {
                console.warn(
                    `[otp] SMTP not configured - email-change code for ${data.email}: ${code}`
                );
            }

            return res.status(200).json({
                message:
                    "Confirmation code sent to new email. Please verify to complete the change.",
                code: "EMAIL_CHANGE_PENDING",
                pendingEmail: data.email,
            });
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
            user: await toPublicUserWithInstitute(user),
        });
    } catch (err) {
        return next(err);
    }
}

// EMAIL CHANGE CONFIRMATION --------------------------------------------
// Verify the OTP code sent to the new email and apply the change.
async function verifyEmailChange(req, res, next) {
    try {
        const { errors, values } = validateEmailChange(req.body);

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

        if (
            !user.pendingEmail ||
            !user.emailChangeCode ||
            !user.emailChangeCodeExpires
        ) {
            return res.status(400).json({
                message: "No pending email change to confirm.",
                code: "NO_PENDING_EMAIL_CHANGE",
            });
        }

        if (user.emailChangeCodeExpires <= new Date()) {
            return res.status(401).json({
                message: "Email change confirmation code has expired.",
                code: "EMAIL_CHANGE_CODE_EXPIRED",
            });
        }

        if (
            !otpCodeMatches(
                user.emailChangeCode,
                user.pendingEmail,
                "email-change",
                values.code
            )
        ) {
            return res.status(401).json({
                message: "Invalid or expired verification code.",
                code: "EMAIL_CHANGE_CODE_INVALID",
            });
        }

        // Apply the email change.
        user.email = user.pendingEmail;
        user.pendingEmail = null;
        user.emailChangeCode = null;
        user.emailChangeCodeExpires = null;
        await user.save();

        await activity.record({
            user,
            action: "user.email_change_confirmed",
            entity: "user",
            entityId: user._id,
            description: `${user.name} changed email to ${user.email}.`,
        });

        return res.status(200).json({
            message: "Email changed successfully.",
            user: await toPublicUserWithInstitute(user),
        });
    } catch (err) {
        return next(err);
    }
}

// ONE-TIME PASSWORD CODES ----------------------------------------------
// Password changes and resets never ask for the old password: the server
// emails a 6-digit code instead. A stolen session alone cannot take over an
// account, and a forgotten password can be recovered by whoever can read
// the mailbox. Codes are stored hashed, single-use, short-lived and
// attempt-limited so they cannot be brute-forced or replayed.

const OTP_PURPOSE = {
    change: "password-change",
    reset: "password-reset",
};

function otpFailure(res, reason) {
    if (reason === "locked") {
        return res.status(401).json({
            message: "Too many attempts. Request a new code.",
            code: "OTP_LOCKED",
        });
    }

    return res.status(401).json({
        message: "Invalid or expired verification code.",
        code: "OTP_INVALID",
    });
}

function emailNotConfigured(res) {
    return res.status(503).json({
        message:
            "Email delivery is not configured on this server. Ask an administrator to set the SMTP environment variables.",
        code: "EMAIL_NOT_CONFIGURED",
    });
}

/**
 * Create, store (hashed) and deliver a code for one account + purpose.
 * Returns { sent, devOtp?, cooldown?, retryAfter?, unavailable? }.
 */
async function issueOtpCode({ email, name, purpose }) {
    if (!mailer.isConfigured() && config.isProduction) {
        // Never mint codes we cannot deliver: users would be left staring at
        // a form with no way to see the code. Fail fast instead.
        return { unavailable: true };
    }

    const cooldownMs = config.otp.cooldownSeconds * 1000;
    if (cooldownMs > 0) {
        const latest = await OtpCode.findOne({ email, purpose })
            .sort({ createdAt: -1 })
            .select("createdAt")
            .lean();

        if (latest && Date.now() - new Date(latest.createdAt).getTime() < cooldownMs) {
            const waited = Date.now() - new Date(latest.createdAt).getTime();
            return {
                cooldown: true,
                retryAfter: Math.max(1, Math.ceil((cooldownMs - waited) / 1000)),
            };
        }
    }

    const code = generateOtpCode();

    // Only the newest code is ever valid.
    await OtpCode.deleteMany({ email, purpose });
    await OtpCode.create({
        email,
        purpose,
        codeHash: hashOtpCode(email, purpose, code),
        expiresAt: new Date(Date.now() + config.otp.ttlMinutes * 60 * 1000),
    });

    if (mailer.isConfigured()) {
        await mailer.sendOtpEmail({ to: email, name, code, purpose });
        return { sent: true };
    }

    // Dev/test convenience only (never reached in production): surface the
    // code in the response so the flow works before SMTP credentials exist.
    console.warn(`[otp] SMTP not configured - ${purpose} code for ${email}: ${code}`);
    return { sent: true, devOtp: code };
}

/**
 * Validate and consume a code (single use, expiring, attempt-limited).
 * Returns { ok: true } or { ok: false, reason: "invalid" | "expired" | "locked" }.
 */
async function consumeOtpCode({ email, purpose, code }) {
    const otp = await OtpCode.findOne({ email, purpose }).sort({ createdAt: -1 });

    if (!otp) {
        return { ok: false, reason: "invalid" };
    }

    if (otp.expiresAt <= new Date()) {
        await OtpCode.deleteOne({ _id: otp._id });
        return { ok: false, reason: "expired" };
    }

    if (otp.attempts >= config.otp.maxAttempts) {
        await OtpCode.deleteOne({ _id: otp._id });
        return { ok: false, reason: "locked" };
    }

    if (!otpCodeMatches(otp.codeHash, email, purpose, code)) {
        otp.attempts += 1;
        const locked = otp.attempts >= config.otp.maxAttempts;

        if (locked) {
            await OtpCode.deleteOne({ _id: otp._id });
        } else {
            await otp.save();
        }

        return { ok: false, reason: locked ? "locked" : "invalid" };
    }

    // Single use: success invalidates every outstanding code for this flow.
    await OtpCode.deleteMany({ email, purpose });
    return { ok: true };
}

// CHANGE PASSWORD, step 1 (signed in) ----------------------------------
// POST /auth/password/otp - emails a code to the account's own address.
async function requestPasswordOtp(req, res, next) {
    try {
        if (!isValidObjectId(req.user.id)) {
            return res.status(401).json({ message: "Invalid token.", code: "TOKEN_INVALID" });
        }

        const user = await User.findById(req.user.id).select("name email password");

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

        const result = await issueOtpCode({
            email: user.email,
            name: user.name,
            purpose: OTP_PURPOSE.change,
        });

        if (result.unavailable) {
            return emailNotConfigured(res);
        }

        if (result.cooldown) {
            res.setHeader("Retry-After", String(result.retryAfter));
            return res.status(429).json({
                message: `Please wait ${result.retryAfter} seconds before requesting another code.`,
                code: "OTP_COOLDOWN",
            });
        }

        const payload = { message: `We sent a verification code to ${user.email}.` };
        if (result.devOtp) payload.devOtp = result.devOtp;
        return res.status(200).json(payload);
    } catch (err) {
        return next(err);
    }
}

// CHANGE PASSWORD, step 2 (signed in) ----------------------------------
// POST /auth/password/verify - applies the new password after the code.
async function verifyPasswordOtp(req, res, next) {
    try {
        const { errors, values } = validateOtpPassword(req.body);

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

        const consumed = await consumeOtpCode({
            email: user.email,
            purpose: OTP_PURPOSE.change,
            code: values.code,
        });

        if (!consumed.ok) {
            return otpFailure(res, consumed.reason);
        }

        user.password = await bcrypt.hash(values.newPassword, config.bcryptRounds);
        user.failedLoginAttempts = 0;
        user.lockoutUntil = null;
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

// FORGOT PASSWORD, step 1 (public) -------------------------------------
// POST /auth/password/forgot - answers identically for known and unknown
// addresses so the endpoint cannot be used to discover registered emails.
async function requestPasswordReset(req, res, next) {
    try {
        const email = normalizeEmail(req.body && req.body.email);

        if (!EMAIL_PATTERN.test(email) || email.length > 254) {
            return res.status(400).json({ message: "Enter a valid email address." });
        }

        const generic = {
            message: "If that address has an account, a verification code has been sent.",
        };

        const user = await User.findOne({ email }).select("name email password");

        if (!user || !user.password) {
            // No code is created; the caller cannot tell the difference.
            return res.status(200).json(generic);
        }

        const result = await issueOtpCode({
            email: user.email,
            name: user.name,
            purpose: OTP_PURPOSE.reset,
        });

        if (result.unavailable) {
            return emailNotConfigured(res);
        }

        if (result.cooldown) {
            // Stay generic: a 429 here would reveal that the address exists.
            return res.status(200).json(generic);
        }

        const payload = { ...generic };
        if (result.devOtp) payload.devOtp = result.devOtp;
        return res.status(200).json(payload);
    } catch (err) {
        return next(err);
    }
}

// FORGOT PASSWORD, step 2 (public) -------------------------------------
// POST /auth/password/reset - sets the password and signs every session
// out, because a reset can follow a compromise.
async function resetPassword(req, res, next) {
    try {
        const { errors, values } = validateOtpPassword(req.body, { requireEmail: true });

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        // Consume first: unknown addresses have no code, so they fail with
        // the same response as a wrong code instead of "user not found".
        const consumed = await consumeOtpCode({
            email: values.email,
            purpose: OTP_PURPOSE.reset,
            code: values.code,
        });

        if (!consumed.ok) {
            return otpFailure(res, consumed.reason);
        }

        const user = await User.findOne({ email: values.email }).select("+password");

        if (!user || !user.password) {
            return otpFailure(res, "invalid");
        }

        user.password = await bcrypt.hash(values.newPassword, config.bcryptRounds);
        user.failedLoginAttempts = 0;
        user.lockoutUntil = null;
        await user.save();

        await Session.updateMany({ user: user._id }, { $set: { revokedAt: new Date() } });
        await OtpCode.deleteMany({ email: values.email, purpose: OTP_PURPOSE.reset });

        await activity.record({
            user,
            action: "user.password_reset",
            entity: "user",
            entityId: user._id,
            description: `${user.name} reset their password.`,
        });

        return res.status(200).json({ message: "Password reset. You can now sign in." });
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
// INSTITUTE (own institute only; admin route) -----------------------------
async function updateInstitute(req, res, next) {
    try {
        const name = typeof (req.body && req.body.name) === "string" ? req.body.name.trim() : "";

        if (name.length < 2 || name.length > 120) {
            return validationError(res, [{ field: "name", message: "Institute name must be 2–120 characters." }]);
        }

        if (!req.user.instituteId) {
            return res.status(400).json({
                message: "Your account is not linked to an institute.",
                code: "INSTITUTE_REQUIRED",
            });
        }

        const institute = await Institute.findByIdAndUpdate(
            req.user.instituteId,
            { $set: { name } },
            { returnDocument: "after", runValidators: true }
        );

        if (!institute) {
            return res.status(404).json({ message: "Institute not found.", code: "INSTITUTE_NOT_FOUND" });
        }

        const user = await User.findById(req.user.id);

        return res.status(200).json({
            message: "Institute updated.",
            institute: { id: institute._id.toString(), name: institute.name, code: institute.code },
            user: user ? await toPublicUserWithInstitute(user) : undefined,
        });
    } catch (err) {
        return next(err);
    }
}

async function listUsers(req, res, next) {
    try {
        const users = await User.find({ instituteId: req.user.instituteId || null })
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
    updateInstitute,
    verifyEmailChange,
    requestPasswordOtp,
    verifyPasswordOtp,
    requestPasswordReset,
    resetPassword,
    listUsers,
    signToken,
    toPublicUser,
    toPublicUserWithInstitute,
    createInstituteWithRetry,
};
