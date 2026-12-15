#!/usr/bin/env node
/*
 * End-to-end smoke test.
 *
 * Starts the real server against a throwaway MongoDB database, exercises the
 * API with plain HTTP requests, then drops that database. No test framework
 * and no extra dependencies.
 *
 * Usage: npm test
 */
"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.SMOKE_PORT) || 8099;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const MONGO_URI =
    process.env.SMOKE_MONGO_URI ||
    "mongodb://127.0.0.1:27017/student_manager_smoke";
const JWT_SECRET = "smoke-test-jwt-secret";

const PASSWORD = "correct-horse-battery";
const email = `smoke-${Date.now()}@example.com`;

let passed = 0;
const failures = [];

function check(name, condition, detail) {
    if (condition) {
        passed += 1;
        console.log(`  PASS  ${name}`);
        return;
    }

    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` - ${detail}` : ""}`);
}

async function request(method, route, options = {}) {
    const headers = { ...(options.headers || {}) };

    if (options.token) {
        headers.Authorization = `Bearer ${options.token}`;
    }

    let body;

    if (options.rawBody !== undefined) {
        body = options.rawBody;
        headers["Content-Type"] = headers["Content-Type"] || "application/json";
    } else if (options.body !== undefined) {
        body = JSON.stringify(options.body);
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(`${BASE_URL}${route}`, {
        method,
        headers,
        body,
    });

    const text = await response.text();

    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch (err) {
        json = null;
    }

    return { status: response.status, body: json, text };
}

async function waitForServer(timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        try {
            const response = await fetch(`${BASE_URL}/test`);
            if (response.ok) {
                return true;
            }
        } catch (err) {
            // not listening yet
        }

        await new Promise((resolve) => setTimeout(resolve, 200));
    }

    return false;
}

function startServer() {
    const child = spawn(process.execPath, [path.join(ROOT, "server.js")], {
        cwd: ROOT,
        env: {
            ...process.env,
            PORT: String(PORT),
            MONGO_URI,
            JWT_SECRET,
            NODE_ENV: "test",
            BCRYPT_ROUNDS: "4",
        },
        stdio: "ignore",
        windowsHide: true,
    });

    child.exited = false;
    child.on("exit", () => {
        child.exited = true;
    });

    return child;
}

function stopServer(child) {
    return new Promise((resolve) => {
        if (!child || child.exited) {
            resolve();
            return;
        }

        const timer = setTimeout(resolve, 5000);
        child.on("exit", () => {
            clearTimeout(timer);
            resolve();
        });
        child.kill();
    });
}

async function dropDatabase() {
    await mongoose.connect(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
}

async function runTests() {
    // --- public routes -----------------------------------------------------
    let response = await request("GET", "/test");
    check("health check responds", response.status === 200 && /working/.test(response.text));

    response = await request("GET", "/does-not-exist");
    check("unknown route returns 404 JSON", response.status === 404 && response.body.message);

    // --- auth guard --------------------------------------------------------
    response = await request("GET", "/students");
    check(
        "students require a token",
        response.status === 401 && response.body.code === "AUTH_REQUIRED"
    );

    response = await request("GET", "/students", {
        headers: { Authorization: "Basic dXNlcjpwYXNz" },
    });
    check("non-Bearer scheme is rejected", response.status === 401);

    response = await request("GET", "/students", {
        headers: { Authorization: "Bearer" },
    });
    check("empty Bearer token is rejected", response.status === 401);

    // --- registration ------------------------------------------------------
    response = await request("POST", "/auth/register", {
        body: { name: "Smoke Tester", email, password: PASSWORD },
    });
    check(
        "register returns 201 with token and user",
        response.status === 201 &&
            typeof response.body.token === "string" &&
            response.body.user.email === email
    );
    check("register response never includes a password", !("password" in (response.body.user || {})));

    const registeredToken = response.body.token;

    response = await request("POST", "/auth/register", {
        body: { name: "Duplicate", email, password: PASSWORD },
    });
    check("duplicate email is rejected with 409", response.status === 409);

    response = await request("POST", "/auth/register", {
        body: { name: "Duplicate", email: email.toUpperCase(), password: PASSWORD },
    });
    check("email uniqueness is case-insensitive", response.status === 409);

    response = await request("POST", "/auth/register", {
        body: { name: "Short", email: `short-${Date.now()}@example.com`, password: "tiny" },
    });
    check(
        "short password is rejected",
        response.status === 400 && response.body.errors[0].field === "password"
    );

    response = await request("POST", "/auth/register", {
        body: { name: "Bad Email", email: "not-an-email", password: PASSWORD },
    });
    check(
        "invalid email is rejected",
        response.status === 400 && response.body.errors[0].field === "email"
    );

    // --- login -------------------------------------------------------------
    response = await request("POST", "/auth/login", {
        body: { email, password: "wrong-password" },
    });
    check("wrong password is rejected", response.status === 401);

    response = await request("POST", "/auth/login", {
        body: { email: "nobody@example.com", password: PASSWORD },
    });
    check("unknown email is rejected", response.status === 401);

    response = await request("POST", "/auth/login", {
        body: { email: email.toUpperCase(), password: PASSWORD },
    });
    check(
        "login works with differently-cased email",
        response.status === 200 && typeof response.body.token === "string"
    );

    const token = response.body.token;

    // --- token handling ----------------------------------------------------
    response = await request("GET", "/auth/me", { token });
    check(
        "/auth/me returns the current user",
        response.status === 200 && response.body.user.email === email
    );

    response = await request("GET", "/auth/me", { token: "garbage.token.value" });
    check("garbage token is rejected", response.status === 401 && response.body.code === "TOKEN_INVALID");

    response = await request("GET", "/auth/me", {
        token: jwt.sign({ id: "000000000000000000000000" }, "the-wrong-secret"),
    });
    check("token signed with another secret is rejected", response.status === 401);

    response = await request("GET", "/auth/me", {
        token: jwt.sign({ id: "000000000000000000000000" }, JWT_SECRET, { expiresIn: -10 }),
    });
    check(
        "expired token is reported as expired",
        response.status === 401 && response.body.code === "TOKEN_EXPIRED"
    );

    response = await request("GET", "/students", {
        headers: { Authorization: `bearer ${registeredToken}` },
    });
    check("Bearer scheme is case-insensitive", response.status === 200);

    // --- student CRUD ------------------------------------------------------
    response = await request("POST", "/students", {
        token,
        body: { name: "Alice Johnson", age: 15, grade: "10" },
    });
    check("create student returns 201", response.status === 201 && response.body._id);
    const studentId = response.body._id;

    response = await request("POST", "/students", {
        token,
        body: { name: "Injected", age: 20, grade: "12", isAdmin: true, role: "admin" },
    });
    check(
        "unknown fields are ignored on create",
        response.status === 201 && response.body.isAdmin === undefined && response.body.role === undefined
    );
    const injectedId = response.body._id;

    response = await request("POST", "/students", {
        token,
        body: { name: "Bob", age: 0, grade: "9" },
    });
    check(
        "invalid age is rejected",
        response.status === 400 && response.body.errors.some((e) => e.field === "age")
    );

    response = await request("POST", "/students", {
        token,
        body: { name: "Bob", grade: "9" },
    });
    check("missing age is rejected", response.status === 400);

    response = await request("GET", `/students/${studentId}`, { token });
    check("read one student", response.status === 200 && response.body.name === "Alice Johnson");

    response = await request("GET", "/students/not-an-object-id", { token });
    check("malformed id returns 400", response.status === 400);

    response = await request("GET", "/students/000000000000000000000000", { token });
    check("well-formed but missing id returns 404", response.status === 404);

    response = await request("PUT", `/students/${studentId}`, {
        token,
        body: { age: 16 },
    });
    check(
        "partial update keeps other fields",
        response.status === 200 && response.body.age === 16 && response.body.name === "Alice Johnson"
    );

    response = await request("PUT", `/students/${studentId}`, {
        token,
        body: { age: -5 },
    });
    check("invalid update is rejected", response.status === 400);

    response = await request("PUT", `/students/${studentId}`, {
        token,
        body: {},
    });
    check("empty update is rejected", response.status === 400);

    response = await request("PUT", "/students/abc", { token, body: { age: 10 } });
    check("update with malformed id returns 400", response.status === 400);

    response = await request("DELETE", `/students/${injectedId}`, { token });
    check("delete student returns 200", response.status === 200);

    response = await request("GET", `/students/${injectedId}`, { token });
    check("deleted student is gone", response.status === 404);

    response = await request("DELETE", `/students/${injectedId}`, { token });
    check("deleting twice returns 404", response.status === 404);

    // --- malformed input ---------------------------------------------------
    response = await request("POST", "/auth/login", { rawBody: "{not json" });
    check("malformed JSON is rejected", response.status === 400);

    response = await request("POST", "/auth/register", { body: {} });
    check("missing registration fields return 400", response.status === 400);

    // --- cleanup -----------------------------------------------------------
    await request("DELETE", `/students/${studentId}`, { token });
}

async function main() {
    console.log(`Starting server on port ${PORT} (db: student_manager_smoke)...\n`);
    const child = startServer();

    let started = false;

    try {
        started = await waitForServer();

        if (!started) {
            console.error(
                "Server did not start. Is MongoDB running? Is the port free?\n" +
                    "Start it manually with: npm start"
            );
            process.exitCode = 1;
            return;
        }

        await runTests();
    } finally {
        await stopServer(child);

        try {
            await dropDatabase();
        } catch (err) {
            console.warn(`Could not drop the test database: ${err.message}`);
        }
    }

    console.log(`\n${passed} passed, ${failures.length} failed`);

    if (failures.length > 0) {
        console.log(`\nFailed checks:\n${failures.map((name) => `  - ${name}`).join("\n")}`);
        process.exitCode = 1;
    }
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
