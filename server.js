const path = require("path");
const express = require("express");
const mongoose = require("mongoose");
const config = require("./config");

const app = express();

app.disable("x-powered-by");

app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
});

app.use(express.json({ limit: "10kb" }));
app.use(express.static(path.join(__dirname, "public")));

// Routes
const studentRoutes = require("./routes/studentRoutes");
const authRoutes = require("./routes/authRoutes");

app.use("/students", studentRoutes);
app.use("/auth", authRoutes);

// Convenience alias so /login works as well as /login.html
app.get("/login", (req, res) => res.redirect("/login.html"));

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

    console.error(err);
    return res.status(500).json({ message: "Server error." });
});

async function start() {
    try {
        await mongoose.connect(config.mongoUri);
        console.log(`MongoDB connected (${mongoose.connection.name})`);
    } catch (err) {
        console.error("MongoDB connection failed:", err.message);
        console.error("Is MongoDB running? Check MONGO_URI in .env.");
        process.exit(1);
    }

    const server = app.listen(config.port, () => {
        console.log(`Server is running on http://localhost:${config.port}`);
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
