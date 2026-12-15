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
        throw new Error(
            "JWT_SECRET must be set when NODE_ENV=production. " +
            "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
        );
    }

    jwtSecret = "dev-only-insecure-jwt-secret-change-me";
    console.warn(
        "[config] JWT_SECRET is not set - using an insecure development secret.\n" +
        "[config] Create a .env file (see .env.example) before deploying."
    );
}

const rounds = Number(process.env.BCRYPT_ROUNDS) || 10;

module.exports = {
    isProduction,
    port: Number(process.env.PORT) || 8000,
    mongoUri: process.env.MONGO_URI || "mongodb://127.0.0.1:27017/mydatabase",
    jwt: {
        secret: jwtSecret,
        expiresIn: process.env.JWT_EXPIRES_IN || "1h",
        algorithm: "HS256",
    },
    bcryptRounds: Math.min(15, Math.max(4, rounds)),
};
