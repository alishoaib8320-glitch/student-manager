const crypto = require("crypto");
const config = require("../config");

const OTP_LENGTH = 6;
const CODE_SPACE = 10 ** OTP_LENGTH;

/**
 * Generate a cryptographically random 6-digit code (000000-999999).
 * `randomInt` is used instead of Math.random, which is predictable.
 */
function generateOtpCode() {
    return String(crypto.randomInt(0, CODE_SPACE)).padStart(OTP_LENGTH, "0");
}

/**
 * Hash a code with HMAC-SHA256 keyed by the server secret, bound to the
 * email and purpose. Keying prevents rainbow-table attacks against the small
 * 6-digit space, and binding stops a code issued for one purpose (or one
 * account) from being replayed against another.
 */
function hashOtpCode(email, purpose, code) {
    return crypto
        .createHmac("sha256", config.jwt.secret)
        .update(`${purpose}:${String(email).toLowerCase()}:${code}`)
        .digest("hex");
}

/** Constant-time comparison of a candidate code against a stored hash. */
function otpCodeMatches(storedHash, email, purpose, code) {
    if (typeof storedHash !== "string" || typeof code !== "string") {
        return false;
    }

    const candidate = Buffer.from(hashOtpCode(email, purpose, code), "utf8");
    const stored = Buffer.from(storedHash, "utf8");

    if (candidate.length !== stored.length) {
        return false;
    }

    return crypto.timingSafeEqual(candidate, stored);
}

/** Codes are exactly 6 digits. */
function isWellFormedOtpCode(code) {
    return typeof code === "string" && new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code);
}

module.exports = {
    OTP_LENGTH,
    generateOtpCode,
    hashOtpCode,
    otpCodeMatches,
    isWellFormedOtpCode,
};
