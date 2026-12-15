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
const NEW_PASSWORD = "another-secure-passphrase";
// Keeps the login rate-limit test short (see AUTH_RATE_LIMIT_LOGIN_MAX below).
const LOGIN_RATE_MAX = 8;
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

    return { status: response.status, body: json, text, headers: response.headers };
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
            AUTH_RATE_LIMIT_LOGIN_MAX: String(LOGIN_RATE_MAX),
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

    response = await request("POST", "/auth/register", {
        body: {
            name: "Sneaky Admin",
            email: `admin-${Date.now()}@example.com`,
            password: PASSWORD,
            role: "admin",
        },
    });
    check(
        "registration cannot self-assign the admin role",
        response.status === 201 && response.body.user.role === "user"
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

    // --- account settings (profile / password / roles) -------------------
    const secondEmail = `second-${Date.now()}@example.com`;
    response = await request("POST", "/auth/register", {
        body: { name: "Second User", email: secondEmail, password: PASSWORD },
    });
    check("second account registers", response.status === 201);

    response = await request("PATCH", "/auth/profile", {
        token,
        body: { name: "Smoke Tester Renamed" },
    });
    check(
        "profile name update works",
        response.status === 200 && response.body.user.name === "Smoke Tester Renamed"
    );

    response = await request("PATCH", "/auth/profile", {
        token,
        body: { email: secondEmail },
    });
    check("profile cannot take another user's email", response.status === 409);

    response = await request("PATCH", "/auth/profile", { token, body: { name: "x" } });
    check(
        "invalid profile name is rejected",
        response.status === 400 && response.body.errors.some((e) => e.field === "name")
    );

    response = await request("PATCH", "/auth/profile", { token, body: {} });
    check("empty profile update is rejected", response.status === 400);

    response = await request("PATCH", "/auth/password", {
        token,
        body: { currentPassword: "wrong-password-123", newPassword: NEW_PASSWORD },
    });
    check(
        "wrong current password is rejected",
        response.status === 401 && response.body.code === "BAD_PASSWORD"
    );

    response = await request("PATCH", "/auth/password", {
        token,
        body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    check("password change succeeds", response.status === 200);

    response = await request("POST", "/auth/login", {
        body: { email, password: NEW_PASSWORD },
    });
    check("login works with the new password", response.status === 200);

    response = await request("POST", "/auth/login", {
        body: { email, password: PASSWORD },
    });
    check("old password no longer works", response.status === 401);

    response = await request("GET", "/auth/users", { token });
    check(
        "non-admin cannot list users",
        response.status === 403 && response.body.code === "FORBIDDEN"
    );

    // --- list: search / filter / sort / pagination / export --------------
    response = await request("GET", "/students?page=1&limit=10", { token });
    check(
        "list returns a pagination envelope",
        response.status === 200 &&
            Array.isArray(response.body.students) &&
            response.body.pagination.total >= 1 &&
            response.body.pagination.totalPages >= 1
    );

    response = await request("GET", "/students?limit=1000", { token });
    check(
        "limit is clamped to 100",
        response.status === 200 && response.body.pagination.limit === 100
    );

    const uniqueName = `Zebulon Searchable ${Date.now()}`;
    response = await request("POST", "/students", {
        token,
        body: { name: uniqueName, age: 19, grade: "11" },
    });
    check("create student for the search test", response.status === 201);
    const searchId = response.body._id;

    response = await request(
        "GET",
        `/students?search=${encodeURIComponent(uniqueName)}`,
        { token }
    );
    check(
        "search finds a student by name",
        response.status === 200 &&
            response.body.pagination.total === 1 &&
            response.body.students[0]._id === searchId
    );

    response = await request("GET", "/students?search=zz-no-such-student-zz", { token });
    check(
        "search can return zero results",
        response.status === 200 && response.body.pagination.total === 0
    );

    response = await request("GET", "/students?grade=11", { token });
    check(
        "grade filter narrows the list",
        response.status === 200 &&
            response.body.students.every((s) => s.grade === "11")
    );

    response = await request("GET", "/students?sortBy=name&order=asc", { token });
    check(
        "sorting by name works",
        response.status === 200 &&
            response.body.students.every(
                (s, i, all) => i === 0 || all[i - 1].name.localeCompare(s.name) <= 0
            )
    );

    response = await request("GET", "/students?page=999", { token });
    check(
        "out-of-range page returns an empty list",
        response.status === 200 && response.body.students.length === 0
    );

    response = await request("GET", "/students/grades", { token });
    check(
        "distinct grades endpoint",
        response.status === 200 &&
            Array.isArray(response.body.grades) &&
            response.body.grades.includes("10") &&
            response.body.grades.includes("11")
    );

    response = await request("GET", "/students/export", { token });
    check(
        "CSV export returns a CSV file",
        response.status === 200 &&
            /text\/csv/.test(response.headers.get("content-type") || "") &&
            response.text.includes("Name,Age,Grade") &&
            response.text.includes("Zebulon")
    );

    response = await request("GET", "/students/export", {});
    check("CSV export requires a token", response.status === 401);

    // --- dashboard & activity log ---------------------------------------
    response = await request("GET", "/stats/dashboard", { token });
    check(
        "dashboard returns totals",
        response.status === 200 &&
            response.body.totals.students >= 1 &&
            typeof response.body.totals.avgAge === "number" &&
            typeof response.body.totals.grades === "number"
    );
    check(
        "dashboard grade distribution",
        Array.isArray(response.body.gradeDistribution) &&
            response.body.gradeDistribution.some((g) => g.grade === "10" && g.count >= 1)
    );
    check(
        "dashboard age distribution has four buckets",
        Array.isArray(response.body.ageDistribution) &&
            response.body.ageDistribution.length === 4 &&
            response.body.ageDistribution.every((b) => typeof b.count === "number")
    );
    check(
        "dashboard monthly adds covers six months",
        Array.isArray(response.body.monthlyAdds) && response.body.monthlyAdds.length === 6
    );
    check(
        "dashboard recent students",
        Array.isArray(response.body.recentStudents) && response.body.recentStudents.length >= 1
    );
    check(
        "dashboard recent activity",
        Array.isArray(response.body.recentActivity) && response.body.recentActivity.length >= 1
    );

    response = await request("GET", "/activity?page=1&limit=5", { token });
    check(
        "activity log is paginated",
        response.status === 200 &&
            Array.isArray(response.body.items) &&
            response.body.items.length >= 1 &&
            response.body.pagination.total >= 1
    );
    check(
        "activity entries carry a description",
        response.body.items.every((i) => typeof i.description === "string" && i.description.length > 0)
    );

    response = await request("GET", "/activity?limit=100", { token });
    const actions = response.body.items.map((i) => i.action);
    check("student creation was logged", actions.includes("student.create"));
    check("login was logged", actions.includes("auth.login"));
    check("password change was logged", actions.includes("user.password_change"));

    // --- rate limiting on login -----------------------------------------
    const limitedEmail = `limited-${Date.now()}@example.com`;
    let rateLimited = false;

    for (let attempt = 0; attempt <= LOGIN_RATE_MAX + 2; attempt += 1) {
        response = await request("POST", "/auth/login", {
            body: { email: limitedEmail, password: "wrong-password" },
        });

        if (response.status === 429) {
            rateLimited = true;
            break;
        }
    }

    check(
        "login rate limit kicks in",
        rateLimited &&
            response.body.code === "RATE_LIMITED" &&
            Boolean(response.headers.get("retry-after"))
    );

    // --- malformed input ---------------------------------------------------
    response = await request("POST", "/auth/login", { rawBody: "{not json" });
    check("malformed JSON is rejected", response.status === 400);

    response = await request("POST", "/auth/register", { body: {} });
    check("missing registration fields return 400", response.status === 400);

    // --- cleanup -----------------------------------------------------------
    await request("DELETE", `/students/${studentId}`, { token });
    await request("DELETE", `/students/${searchId}`, { token });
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
