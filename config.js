const path = require("path");

// Load a local .env file without pulling in an extra dependency.
// Node's loader never overrides variables that are already set in the
// environment, so real deployment secrets always win over the file.
const envPath = path.join(__dirname, ".env");
try {
    if (typeof process.loadEnvFile === "function") {
        process.loadEnvFile(envPath);
    }
} catch (err) {
    if (err.code !== "ENOENT") {
        console.warn(`Could not load ${envPath}: ${err.message}`);
    }
}

const isProduction = process.env.NODE_ENV === "production";

// A secret must never be silently invented in production: a random or
// guessed secret makes tokens forgeable. Fail fast instead.
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
    if (isProduction) {
        console.error(
            "[config] FATAL: JWT_SECRET is not set. Refusing to start in production without it. " +
            "Set JWT_SECRET in the hosting platform's environment settings. " +
            "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
        );
        throw new Error("JWT_SECRET must be set when NODE_ENV=production.");
    }

    jwtSecret = "dev-only-insecure-jwt-secret-change-me";
    console.warn(
        "[config] JWT_SECRET is not set - using an insecure development secret.\n" +
        "[config] Create a .env file (see .env.example) before deploying."
    );
}

const rounds = Number(process.env.BCRYPT_ROUNDS) || 10;

// Rate limiting for the authentication endpoints (0 disables a limiter).
const rateLimitWindowMs = Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;

// Allowed CORS origins. Empty means same-origin only (the default, and the
// correct setup when Express also serves the built SPA).
const clientOrigins = (process.env.CLIENT_ORIGIN || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
const port = Number(process.env.PORT) || 8000;

// Accept MONGO_URI (canonical) or MONGODB_URI (the name many hosts/docs use).
// In production there is no localhost fallback: fail fast with a clear
// message instead of timing out against 127.0.0.1 on the hosting platform.
const mongoUri =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    (isProduction ? "" : "mongodb://127.0.0.1:27017/mydatabase");

if (!mongoUri) {
    console.error(
        "[config] FATAL: MONGO_URI (or MONGODB_URI) is not set. Refusing to start in production. " +
        "Set it in the hosting platform's environment settings to your MongoDB Atlas connection string (mongodb+srv://...)."
    );
    throw new Error("MONGO_URI (or MONGODB_URI) must be set when NODE_ENV=production.");
}
const oauthApiBaseUrl = (process.env.OAUTH_API_BASE_URL || (!isProduction ? `http://localhost:${port}` : ""))
    .replace(/\/+$/, "");
const oauthClientUrl = (process.env.OAUTH_CLIENT_URL || (!isProduction ? "http://localhost:5173" : ""))
    .replace(/\/+$/, "");

// In production, OAuth redirect origin must come from a configured env var,
// never from the request Host header (prevents session ticket leakage).
if (isProduction && !oauthClientUrl) {
    console.error(
        "[config] FATAL: OAUTH_CLIENT_URL is not set in production. " +
        "Set it to your Render service URL (e.g. https://student-manager-1-xt4v.onrender.com)."
    );
    throw new Error("OAUTH_CLIENT_URL must be set when NODE_ENV=production.");
}

// Outbound SMTP for one-time password codes. Any provider works; the
// defaults target Gmail's submission port (an App Password is required for
// regular Gmail accounts). Secrets stay in the environment.
const smtpPort = Number(process.env.SMTP_PORT) || 587;
const smtpHost = process.env.SMTP_HOST || "";
const smtpUser = process.env.SMTP_USER || "";
const smtpPass = process.env.SMTP_PASS || "";

// In production, SMTP must be configured so password reset codes can be
// delivered. Fail fast instead of silently dropping codes.
if (isProduction && !smtpHost && !smtpUser && !smtpPass) {
    console.error(
        "[config] FATAL: SMTP_HOST, SMTP_USER, and SMTP_PASS are not set in production. " +
        "Password reset and change emails cannot be delivered. " +
        "Configure SMTP in the hosting platform's environment settings."
    );
    throw new Error("SMTP_HOST, SMTP_USER, and SMTP_PASS must be set when NODE_ENV=production.");
}

// One-time code policy (all overridable for tests).
const otpTtlMinutes = Number(process.env.OTP_TTL_MINUTES) || 10;
const otpMaxAttempts = Number(process.env.OTP_MAX_ATTEMPTS) || 5;
const otpCooldownSeconds = Number(process.env.OTP_COOLDOWN_SECONDS ?? 60);

function oauthProvider(prefix, provider) {
    const clientId = (process.env[`${prefix}_CLIENT_ID`] || "").trim();
    const clientSecret = (process.env[`${prefix}_CLIENT_SECRET`] || "").trim();
    const callbackUrl = (process.env[`${prefix}_CALLBACK_URL`] ||
        (oauthApiBaseUrl ? `${oauthApiBaseUrl}/auth/oauth/${provider}/callback` : "")).trim();

    // Catch common console misconfiguration early. GitHub's client ID is an
    // opaque application identifier, never an email address. Google web IDs
    // have the documented .apps.googleusercontent.com suffix.
    const validClientId = provider === "google"
        ? clientId.endsWith(".apps.googleusercontent.com")
        : /^[A-Za-z0-9._-]{10,}$/.test(clientId) && !clientId.includes("@");
    let validCallbackUrl = false;
    try {
        const parsed = new URL(callbackUrl);
        validCallbackUrl = parsed.protocol === (isProduction ? "https:" : parsed.protocol);
    } catch {
        validCallbackUrl = false;
    }

    return {
        clientId,
        clientSecret,
        callbackUrl,
        enabled: Boolean(clientId && clientSecret && validClientId && validCallbackUrl),
    };
}

module.exports = {
    isProduction,
    port,
    mongoUri,
    jwt: {
        secret: jwtSecret,
        expiresIn: process.env.JWT_EXPIRES_IN || "1h",
        algorithm: "HS256",
    },
    bcryptRounds: Math.min(15, Math.max(4, rounds)),
    rateLimit: {
        windowMs: rateLimitWindowMs > 0 ? rateLimitWindowMs : 15 * 60 * 1000,
        loginMax: Number(process.env.AUTH_RATE_LIMIT_LOGIN_MAX ?? 10),
        registerMax: Number(process.env.AUTH_RATE_LIMIT_REGISTER_MAX ?? 15),
        passwordMax: Number(process.env.AUTH_RATE_LIMIT_PASSWORD_MAX ?? 5),
        oauthMax: Number(process.env.AUTH_RATE_LIMIT_OAUTH_MAX ?? 30),
    },
    clientOrigins,
    smtp: {
        host: smtpHost,
        port: smtpPort,
        secure: process.env.SMTP_SECURE === "true" || smtpPort === 465,
        user: smtpUser,
        pass: smtpPass,
        from: process.env.SMTP_FROM || (smtpUser ? `StudentHub <${smtpUser}>` : ""),
        enabled: Boolean(smtpHost && smtpUser && smtpPass),
    },
    otp: {
        ttlMinutes: Math.max(1, otpTtlMinutes),
        maxAttempts: Math.max(1, otpMaxAttempts),
        cooldownSeconds: Math.max(0, otpCooldownSeconds),
    },
    oauth: {
        clientUrl: oauthClientUrl,
        cookieDomain: process.env.OAUTH_COOKIE_DOMAIN || "",
        stateTtlMs: 10 * 60 * 1000,
        ticketTtlMs: 5 * 60 * 1000,
        providers: {
            google: oauthProvider("GOOGLE", "google"),
            github: oauthProvider("GITHUB", "github"),
        },
    },
};
