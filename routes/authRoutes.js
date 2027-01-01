const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const { normalizeEmail } = require("../utils/validation");
const config = require("../config");
const authController = require("../controllers/authController");
const oauthController = require("../controllers/oauthController");

const { windowMs, loginMax, registerMax, passwordMax, oauthMax } = config.rateLimit;

// Auth endpoints are the main brute-force target, so each has its own
// budget. Login is limited per IP + email so one noisy account cannot lock
// everyone else out behind a shared IP.
const loginLimiter = rateLimit({
    windowMs,
    max: loginMax,
    keyGenerator: (req) => `login|${req.ip}|${normalizeEmail(req.body && req.body.email)}`,
    message: "Too many login attempts. Please wait a few minutes and try again.",
});

const registerLimiter = rateLimit({
    windowMs,
    max: registerMax,
    keyGenerator: (req) => `register|${req.ip}`,
    message: "Too many accounts created from this address. Please wait a few minutes.",
});

const passwordLimiter = rateLimit({
    windowMs,
    max: passwordMax,
    keyGenerator: (req) => `password|${req.ip}`,
    message: "Too many password attempts. Please wait a few minutes and try again.",
});

const oauthLimiter = rateLimit({
    windowMs,
    max: oauthMax,
    keyGenerator: (req) => `oauth|${req.ip}`,
    message: "Too many OAuth attempts. Please wait a few minutes and try again.",
});

// REGISTER - create an account (never accepts a role from the client)
router.post("/register", registerLimiter, authController.register);

// LOGIN
router.post("/login", loginLimiter, authController.login);

// OAuth providers are optional and only advertised when credentials are set.
router.get("/oauth/providers", oauthController.providers);
router.get("/oauth/:provider", oauthLimiter, oauthController.start);
router.get("/oauth/:provider/callback", oauthLimiter, oauthController.callback);
router.post("/oauth/exchange", oauthLimiter, oauthController.exchange);

// CURRENT USER - lets the client confirm its token is still valid
router.get("/me", authMiddleware, authController.me);

// LOGOUT - revoke the current session server-side (idempotent, no password)
// LOGOUT ALL - revoke every session belonging to the signed-in user
router.post("/logout", authMiddleware.logoutAuth, authController.logout);
router.post("/logout-all", authMiddleware, authController.logoutAll);

// PROFILE - change name/email on the signed-in account
router.patch("/profile", authMiddleware, authController.updateProfile);

// EMAIL CHANGE CONFIRMATION - confirm pending email change with OTP code
router.post(
    "/verify-email-change",
    authMiddleware,
    passwordLimiter,
    authController.verifyEmailChange
);

// INSTITUTE - rename the signed-in admin's own institute
router.patch("/institute", authMiddleware, requireRole("admin"), authController.updateInstitute);

// PASSWORD (OTP) - a code is emailed to the account address; no old
// password is ever typed. The forgot/reset pair works without a session
// for people who cannot sign in at all.
router.post("/password/otp", authMiddleware, passwordLimiter, authController.requestPasswordOtp);
router.post("/password/verify", authMiddleware, passwordLimiter, authController.verifyPasswordOtp);
router.post("/password/forgot", passwordLimiter, authController.requestPasswordReset);
router.post("/password/reset", passwordLimiter, authController.resetPassword);

// USERS - account listing, administrators only
router.get("/users", authMiddleware, requireRole("admin"), authController.listUsers);

module.exports = router;
