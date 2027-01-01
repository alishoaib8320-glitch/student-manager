require("dotenv").config();

const fs = require("fs");
const path = require("path");
const express = require("express");
const mongoose = require("mongoose");
const config = require("./config");
const Session = require("./models/Session");
const OAuthTicket = require("./models/OAuthTicket");

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (config.isProduction) {
        res.setHeader(
            "Strict-Transport-Security",
            "max-age=31536000; includeSubDomains"
        );
    }
    // Content-Security-Policy: allow inline styles (Vite) and same-origin
    // scripts; fonts and images from self; connect to same-origin only.
    res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: https:; " +
        "font-src 'self'; " +
        "connect-src 'self'; " +
        "frame-ancestors 'none';"
    );
    next();
});

// CORS (same-origin by default; see CLIENT_ORIGIN in .env.example).
const cors = require("./middlewares/cors");
app.use(cors(config.clientOrigins));

app.use(express.json({ limit: "10kb" }));

// Frontend (built React app in client/dist) ------------------------------
// Registered BEFORE the API routes on purpose: browser navigations
// (Accept: text/html) must receive the SPA shell even for paths that are
// also API routes (React uses /students, the API uses /students). API
// clients send Accept: */* (fetch default), fall straight through the
// fallback below and reach the routes.
const clientDist = path.join(__dirname, "client", "dist");
const clientIndex = path.join(clientDist, "index.html");

// Always registered: express.static simply passes through when the folder
// does not exist yet (e.g. before the first `npm run build`).
app.use(
    express.static(clientDist, {
        index: false,
        setHeaders: (res, filePath) => {
            // Vite emits content-hashed assets that can be cached hard;
            // the HTML shell must always be revalidated.
            if (filePath.endsWith(".html")) {
                res.setHeader("Cache-Control", "no-cache");
            }
        },
    })
);

// HTML5-history-mode SPA fallback: browser navigations get index.html so
// client-side routes like /students/:id work on refresh and deep links.
app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
        return next();
    }

    // OAuth is initiated and completed by top-level HTML navigations, so it
    // must reach Express even though its browser Accept header includes HTML.
    if (req.path === "/auth/oauth" || req.path.startsWith("/auth/oauth/")) {
        return next();
    }

    const accept = req.headers.accept || "";

    if (!accept.includes("text/html")) {
        return next();
    }

    if (!fs.existsSync(clientIndex)) {
        return next();
    }

    res.setHeader("Cache-Control", "no-cache");
    return res.sendFile(clientIndex);
});

// API routes -------------------------------------------------------------
const studentRoutes = require("./routes/studentRoutes");
const authRoutes = require("./routes/authRoutes");
const statsRoutes = require("./routes/statsRoutes");
const activityRoutes = require("./routes/activityRoutes");

app.use("/auth", authRoutes);
app.use("/students", studentRoutes);
app.use("/stats", statsRoutes);
app.use("/activity", activityRoutes);

// Health check
app.get("/test", (req, res) => {
    res.send("Express is working!");
});

// Unknown routes
app.use((req, res) => {
    res.status(404).json({ message: "Route not found." });
});

// Central error handler: never leak stack traces or raw Mongoose errors.
app.use((err, req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }

    if (err.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Request body must be valid JSON." });
    }

    if (err.type === "entity.too.large") {
        return res.status(413).json({ message: "Request body is too large." });
    }

    if (err.name === "ValidationError" && err.errors) {
        return res.status(400).json({
            message: "Please fix the highlighted fields.",
            errors: Object.values(err.errors).map((item) => ({
                field: item.path,
                message: item.message,
            })),
        });
    }

    if (err.name === "CastError") {
        return res.status(400).json({ message: "Invalid id." });
    }

    // Sanitize error before logging: never log full error objects that may
    // contain request headers, bodies, or stack traces in production logs.
    console.error(
        "Server error:",
        err && err.message ? err.message : String(err)
    );
    return res.status(500).json({ message: "Server error." });
});

async function start() {
    try {
        await mongoose.connect(config.mongoUri);
        console.log(`MongoDB connected (${mongoose.connection.name})`);
        // Ensure the session revocation indexes (including the TTL cleanup
        // index on expiresAt) exist before serving requests. This is a no-op
        // when the indexes are already present.
        await Promise.all([Session.createIndexes(), OAuthTicket.createIndexes()]);
    } catch (err) {
        console.error("MongoDB connection failed:", err.message);
        console.error(
            "Check that MONGO_URI (or MONGODB_URI) is set to a reachable MongoDB connection string. " +
            "On Render that means your Atlas mongodb+srv:// URI, with Atlas Network Access allowing 0.0.0.0/0."
        );
        console.error("Exiting with status 1.");
        process.exit(1);
    }

    const server = app.listen(config.port, "0.0.0.0", () => {
        console.log(`Server is running on port ${config.port} (0.0.0.0)`);

        if (fs.existsSync(clientIndex)) {
            console.log("Serving the React app from client/dist");
        } else {
            console.log(
                "No client build found - run `npm run build` (or `npm run dev:client`) for the UI."
            );
        }
    });

    server.on("error", (err) => {
        console.error("Server failed to listen:", err.message);
        console.error("Exiting with status 1.");
        process.exit(1);
    });

    const shutdown = (signal) => {
        console.log(`\n${signal} received, shutting down...`);
        server.close(async () => {
            await mongoose.disconnect();
            process.exit(0);
        });
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    return server;
}

if (require.main === module) {
    start();
}

module.exports = { app, start };
