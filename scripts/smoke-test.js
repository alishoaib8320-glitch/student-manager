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
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const config = require("../config");
const authController = require("../controllers/authController");
const oauthController = require("../controllers/oauthController");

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

/** A 6-digit code that is guaranteed to differ from the real one. */
function wrongCodeFor(code) {
    return String((Number(code) + 1) % 1000000).padStart(6, "0");
}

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
        redirect: options.redirect,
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
            // The OTP flows issue several codes/verifies per account in one
            // run; give the shared password budget room for them.
            AUTH_RATE_LIMIT_PASSWORD_MAX: "60",
            // Registration happens for every scenario account in one run.
            AUTH_RATE_LIMIT_REGISTER_MAX: "60",
            // Force the dev OTP path (code returned in the response) even if
            // the developer shell happens to define SMTP credentials.
            SMTP_HOST: "",
            SMTP_USER: "",
            SMTP_PASS: "",
            // OAuth integration tests assert the disabled-provider path
            // regardless of any credentials configured in the developer shell.
            GOOGLE_CLIENT_ID: "",
            GOOGLE_CLIENT_SECRET: "",
            GITHUB_CLIENT_ID: "",
            GITHUB_CLIENT_SECRET: "",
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

async function setSmokeUserRole(email, role) {
    await mongoose.connect(MONGO_URI);
    try {
        const result = await User.updateOne({ email }, { $set: { role } });
        if (result.matchedCount !== 1) throw new Error("Smoke user not found for role fixture.");
    } finally {
        await mongoose.disconnect();
    }
}

async function updateSmokeUser(email, update) {
    await mongoose.connect(MONGO_URI);
    try {
        const result = await User.updateOne({ email }, update);
        if (result.matchedCount !== 1) throw new Error("Smoke user not found for update fixture.");
    } finally {
        await mongoose.disconnect();
    }
}

async function deleteSmokeUser(email) {
    await mongoose.connect(MONGO_URI);
    try {
        const result = await User.deleteOne({ email });
        if (result.deletedCount !== 1) throw new Error("Smoke user not found for delete fixture.");
    } finally {
        await mongoose.disconnect();
    }
}

function mockResponse() {
    return {
        statusCode: 200,
        headers: {},
        cookies: {},
        clearedCookies: [],
        body: null,
        redirectUrl: null,
        cookie(name, value, options) {
            this.cookies[name] = { value, options };
            return this;
        },
        clearCookie(name, options) {
            this.clearedCookies.push({ name, options });
            return this;
        },
        setHeader(name, value) {
            this.headers[name] = value;
            return this;
        },
        redirect(status, location) {
            this.statusCode = status;
            this.redirectUrl = location;
            return this;
        },
        status(status) {
            this.statusCode = status;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
    };
}

function oauthRequest(provider, { query = {}, cookies = {}, body } = {}) {
    return {
        params: { provider },
        query,
        body,
        headers: {
            cookie: Object.entries(cookies)
                .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
                .join("; "),
        },
        protocol: "http",
        get: (name) => (name.toLowerCase() === "host" ? `localhost:${PORT}` : ""),
    };
}

async function testOAuthCallbackFlow(provider) {
    const previousSettings = config.oauth.providers[provider];
    const settings = {
        enabled: true,
        clientId: `${provider}-test-client`,
        clientSecret: `${provider}-test-secret`,
        callbackUrl: `http://localhost:${PORT}/auth/oauth/${provider}/callback`,
    };
    config.oauth.providers[provider] = settings;

    const originalFetch = global.fetch;
    const providerId = `${provider}-flow-${Date.now()}`;
    const email = `${provider}-flow-${Date.now()}@example.com`;
    let postedVerifier = "";
    let fetchCalls = 0;

    try {
        const startResponse = mockResponse();
        oauthController.start(oauthRequest(provider), startResponse);
        const authUrl = new URL(startResponse.redirectUrl);
        const stateCookie = startResponse.cookies[`sm_oauth_state_${provider}`];
        const [state, verifier] = stateCookie.value.split(".");
        const expectedChallenge = crypto.createHash("sha256").update(verifier).digest("base64url");
        check(
            `${provider} OAuth start uses state, PKCE S256, and an HttpOnly state cookie`,
            startResponse.statusCode === 302 && authUrl.searchParams.get("state") === state &&
                authUrl.searchParams.get("code_challenge") === expectedChallenge &&
                authUrl.searchParams.get("code_challenge_method") === "S256" &&
                stateCookie.options.httpOnly && stateCookie.options.sameSite === "lax"
        );

        global.fetch = async (url, options = {}) => {
            fetchCalls += 1;
            const address = String(url);
            if (address.endsWith("/token") || address.endsWith("/access_token")) {
                postedVerifier = new URLSearchParams(options.body).get("code_verifier") || "";
                return { ok: true, json: async () => ({ access_token: `${provider}-access-token` }) };
            }
            if (provider === "google" && address.includes("openidconnect.googleapis.com/v1/userinfo")) {
                return {
                    ok: true,
                    json: async () => ({
                        sub: providerId,
                        email,
                        email_verified: true,
                        name: "Google Flow Tester",
                    }),
                };
            }
            if (provider === "github" && address.endsWith("/user")) {
                return { ok: true, json: async () => ({ id: providerId, login: "github-flow", name: "GitHub Flow Tester" }) };
            }
            if (provider === "github" && address.endsWith("/user/emails")) {
                return {
                    ok: true,
                    json: async () => [{ email, primary: true, verified: true }],
                };
            }
            throw new Error(`Unexpected mocked OAuth request: ${address}`);
        };

        const callbackResponse = mockResponse();
        await oauthController.callback(
            oauthRequest(provider, {
                query: { state, code: `${provider}-authorization-code` },
                cookies: { [`sm_oauth_state_${provider}`]: stateCookie.value },
            }),
            callbackResponse
        );

        const redirect = new URL(callbackResponse.redirectUrl);
        const ticket = new URLSearchParams(redirect.hash.slice(1)).get("oauth_ticket");
        const exchangeCookie = callbackResponse.cookies.sm_oauth_exchange;
        check(
            `${provider} callback verifies the profile and returns a one-use ticket (never a JWT)`,
            callbackResponse.statusCode === 302 && ticket && exchangeCookie?.options?.httpOnly &&
                redirect.hash.includes("oauth_ticket=") && !redirect.hash.includes("token=")
        );
        check(
            `${provider} code exchange uses the original PKCE verifier`,
            postedVerifier === verifier && fetchCalls >= (provider === "google" ? 2 : 3)
        );

        const exchangeResponse = mockResponse();
        await oauthController.exchange(
            oauthRequest(provider, {
                body: { ticket },
                cookies: { sm_oauth_exchange: exchangeCookie.value },
            }),
            exchangeResponse
        );
        const decoded = jwt.verify(exchangeResponse.body.token, config.jwt.secret);
        check(
            `${provider} exchange creates a passwordless session as admin of its own new institute`,
            exchangeResponse.statusCode === 200 && decoded.id === exchangeResponse.body.user.id &&
                decoded.role === "admin" && Boolean(exchangeResponse.body.user.instituteId) &&
                exchangeResponse.body.user.hasPassword === false &&
                exchangeResponse.body.user.authProviders.includes(provider)
        );

        const replayResponse = mockResponse();
        await oauthController.exchange(
            oauthRequest(provider, {
                body: { ticket },
                cookies: { sm_oauth_exchange: exchangeCookie.value },
            }),
            replayResponse
        );
        check(
            `${provider} exchange ticket cannot be replayed`,
            replayResponse.statusCode === 401 && replayResponse.body?.code === "OAUTH_TICKET_INVALID"
        );
    } finally {
        global.fetch = originalFetch;
        config.oauth.providers[provider] = previousSettings;
    }
}

async function testOAuthIdentityPersistence() {
    await mongoose.connect(MONGO_URI);
    try {
        const linkedEmail = `oauth-link-${Date.now()}@example.com`;
        const localAdmin = await User.create({
            name: "Existing Admin Account",
            email: linkedEmail,
            password: "existing-password-hash",
            role: "admin",
        });
        const linked = await oauthController._findOrCreateOAuthUser("google", {
            id: `google-${Date.now()}`,
            email: linkedEmail,
            name: "Provider Display Name",
            verified: true,
        });
        check(
            "verified Google email links to the existing account without changing name or role",
            !linked.created && linked.user._id.equals(localAdmin._id) &&
                linked.user.name === "Existing Admin Account" && linked.user.role === "admin" &&
                linked.user.authProviders.includes("google")
        );

        const oauthEmail = `oauth-only-${Date.now()}@example.com`;
        const created = await oauthController._findOrCreateOAuthUser("github", {
            id: `github-${Date.now()}`,
            email: oauthEmail,
            name: "GitHub OAuth User",
            verified: true,
        });
        check(
            "OAuth-only account is created without a password, as admin of its own new institute",
            created.created && !created.user.password && created.user.role === "admin" &&
                Boolean(created.user.instituteId) &&
                created.user.authProviders.length === 1 && created.user.authProviders[0] === "github"
        );

        let unverifiedRejected = false;
        try {
            await oauthController._findOrCreateOAuthUser("google", {
                id: `unverified-${Date.now()}`,
                email: `unverified-${Date.now()}@example.com`,
                name: "Unverified User",
                verified: false,
            });
        } catch (err) {
            unverifiedRejected = err.code === "email_unverified";
        }
        check("unverified provider emails cannot create accounts", unverifiedRejected);

        const passwordlessLogin = await request("POST", "/auth/login", {
            body: { email: oauthEmail, password: PASSWORD },
        });
        check(
            "password login for an OAuth-only account fails cleanly (401, not a server error)",
            passwordlessLogin.status === 401 && passwordlessLogin.body?.message === "Invalid email or password"
        );
        // Issue a real server-side session token for this OAuth-only user.
        // The spawned server uses JWT_SECRET from the smoke env, so align the
        // test-process config secret for this one signing call.
        const previousJwtSecret = config.jwt.secret;
        config.jwt.secret = JWT_SECRET;
        let oauthToken;
        try {
            oauthToken = await authController.signToken(created.user);
        } finally {
            config.jwt.secret = previousJwtSecret;
        }
        const passwordChange = await request("POST", "/auth/password/otp", {
            token: oauthToken,
            body: {},
        });
        check(
            "password change gives OAuth-only users a clear, safe response",
            passwordChange.status === 409 && passwordChange.body?.code === "PASSWORD_NOT_SET"
        );

        const oauthStudents = await request("GET", "/students", { token: oauthToken });
        check(
            "OAuth admin session can read its own institute's student records",
            oauthStudents.status === 200 && Array.isArray(oauthStudents.body.students)
        );
        const oauthStudentWrite = await request("POST", "/students", {
            token: oauthToken,
            body: { name: "OAuth Created", age: 20, grade: "10" },
        });
        check(
            "OAuth institute admin can create students in their own institute",
            oauthStudentWrite.status === 201
        );

        const oauthLogout = await request("POST", "/auth/logout", { token: oauthToken });
        check(
            "OAuth session can log out without entering a password",
            oauthLogout.status === 200 && oauthLogout.body.message === "Logged out successfully"
        );
        const oauthAfterLogout = await request("GET", "/auth/me", { token: oauthToken });
        check(
            "logged-out OAuth token is revoked by the backend",
            oauthAfterLogout.status === 401 && oauthAfterLogout.body.code === "TOKEN_REVOKED"
        );

        await testOAuthCallbackFlow("google");
        await testOAuthCallbackFlow("github");

        // Regression: persisted OAuthTicket survives across fresh module loads (e.g. Render restarts/instances)
        const OAuthTicket = require("../models/OAuthTicket");
        const persistUser = await User.findOne({ authProviders: "google" });
        const rawTicket = crypto.randomBytes(32).toString("base64url");
        const rawBinding = crypto.randomBytes(32).toString("base64url");
        await OAuthTicket.create({
            ticketHash: crypto.createHash("sha256").update(rawTicket).digest("hex"),
            bindingHash: crypto.createHash("sha256").update(rawBinding).digest("hex"),
            userId: persistUser._id,
            provider: "google",
            expiresAt: new Date(Date.now() + 60000),
        });
        const wrongBindingExchange = await request("POST", "/auth/oauth/exchange", {
            headers: { Cookie: `sm_oauth_exchange=${rawTicket}.wrong-binding` },
            body: { ticket: rawTicket },
        });
        check(
            "wrong OAuth browser binding is rejected without consuming the valid ticket",
            wrongBindingExchange.status === 401 && wrongBindingExchange.body?.code === "OAUTH_TICKET_INVALID"
        );
        const persistedExchange = await request("POST", "/auth/oauth/exchange", {
            headers: { Cookie: `sm_oauth_exchange=${rawTicket}.${rawBinding}` },
            body: { ticket: rawTicket },
        });
        check(
            "persisted OAuth ticket exchanges cleanly across separate server process",
            persistedExchange.status === 200 && Boolean(persistedExchange.body?.token)
        );
        const configProdCheck = require("node:child_process").spawnSync(
            process.execPath,
            ["-e", "require('./config')"],
            {
                cwd: ROOT,
                env: {
                    ...process.env,
                    NODE_ENV: "production",
                    JWT_SECRET: "prod-test-secret",
                    MONGO_URI: "mongodb://127.0.0.1:27017/prod_check",
                    OAUTH_CLIENT_URL: "https://example.com",
                    SMTP_HOST: "smtp.gmail.com",
                },
            }
        );
        check("config.js loads without TDZ errors when NODE_ENV=production", configProdCheck.status === 0);

        const malformedGithubId = require("node:child_process").spawnSync(
            process.execPath,
            ["-e", "process.stdout.write(String(require('./config').oauth.providers.github.enabled))"],
            {
                cwd: ROOT,
                encoding: "utf8",
                env: {
                    ...process.env,
                    NODE_ENV: "test",
                    OAUTH_API_BASE_URL: "http://localhost:8000",
                    OAUTH_CLIENT_URL: "http://localhost:5173",
                    GITHUB_CLIENT_ID: "owner@example.com",
                    GITHUB_CLIENT_SECRET: "test-secret-not-real",
                    GITHUB_CALLBACK_URL: "http://localhost:8000/auth/oauth/github/callback",
                },
            }
        );
        check(
            "malformed email-shaped GitHub client ID is reported disabled",
            malformedGithubId.status === 0 && malformedGithubId.stdout.trim() === "false",
            `status=${malformedGithubId.status} stdout=${JSON.stringify(malformedGithubId.stdout)} stderr=${JSON.stringify(malformedGithubId.stderr)}`
        );
    } finally {
        await mongoose.disconnect();
    }
}

async function runTests() {
    // --- public routes -----------------------------------------------------
    let response = await request("GET", "/test");
    check("health check responds", response.status === 200 && /working/.test(response.text));

    response = await request("GET", "/auth/oauth/providers");
    check(
        "OAuth providers are reported disabled without credentials",
        response.status === 200 && response.body?.providers?.google === false && response.body?.providers?.github === false
    );
    response = await request("GET", "/auth/oauth/google", {
        headers: { Accept: "text/html" },
        redirect: "manual",
    });
    check(
        "OAuth browser navigation reaches Express and gracefully reports missing configuration",
        response.status === 302 && /oauth_error=not_configured/.test(response.headers.get("location") || "")
    );
    response = await request("GET", "/auth/oauth/google/callback", {
        headers: { Accept: "text/html" },
        redirect: "manual",
    });
    check(
        "OAuth callback is not swallowed by the SPA fallback",
        response.status === 302 && /oauth_error=not_configured/.test(response.headers.get("location") || "")
    );
    response = await request("POST", "/auth/oauth/exchange", { body: { ticket: "invalid-ticket" } });
    check(
        "OAuth ticket exchange rejects missing browser binding",
        response.status === 401 && response.body?.code === "OAUTH_TICKET_INVALID"
    );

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

    response = await request("GET", "/students/000000000000000000000000");
    check(
        "student profile requires a token",
        response.status === 401 && response.body.code === "AUTH_REQUIRED"
    );

    response = await request("GET", "/students/grades");
    check(
        "grade list requires a token",
        response.status === 401 && response.body.code === "AUTH_REQUIRED"
    );

    response = await request("GET", "/stats/dashboard");
    check(
        "dashboard analytics require a token",
        response.status === 401 && response.body.code === "AUTH_REQUIRED"
    );

    // --- registration ------------------------------------------------------
    response = await request("POST", "/auth/register", {
        body: { name: "Smoke Tester", email, password: PASSWORD, instituteMode: "create", instituteName: "Smoke Institute" },
    });
    check(
        "register returns 201 with token and user",
        response.status === 201 &&
            typeof response.body.token === "string" &&
            response.body.user.email === email
    );
    check("register response never includes a password", !("password" in (response.body.user || {})));
    check(
        "local account advertises password sign-in only",
        response.body.user?.authProviders?.includes("password") && response.body.user?.hasPassword === true
    );
    check(
        "register response contains only public account fields and no student records",
        !("students" in response.body) &&
            !("student" in response.body) &&
            Object.keys(response.body.user || {}).every((key) =>
                ["id", "name", "email", "role", "instituteId", "instituteName", "instituteCode", "authProviders", "hasPassword", "createdAt"].includes(key)
            )
    );

    const registeredToken = response.body.token;
    const smokeInstituteId = response.body.user?.instituteId;
    const smokeInstituteCode = response.body.user?.instituteCode;
    check(
        "creating an institute makes the creator its admin with an invite code",
        response.body.user?.role === "admin" &&
            response.body.user?.instituteName === "Smoke Institute" &&
            typeof smokeInstituteId === "string" &&
            typeof smokeInstituteCode === "string" &&
            smokeInstituteCode.length === 8
    );

    const memberEmail = `member-${Date.now()}@example.com`;
    response = await request("POST", "/auth/register", {
        body: {
            name: "Smoke Member",
            email: memberEmail,
            password: PASSWORD,
            instituteMode: "join",
            inviteCode: smokeInstituteCode,
        },
    });
    check(
        "joining with an invite code registers a member of that institute",
        response.status === 201 &&
            response.body.user?.role === "user" &&
            response.body.user?.instituteId === smokeInstituteId &&
            response.body.user?.instituteName === "Smoke Institute" &&
            response.body.user?.instituteCode == null
    );
    const memberToken = response.body?.token;

    response = await request("GET", "/students", { token: memberToken });
    check(
        "signed-in member can list student records (view-only)",
        response.status === 200 && Array.isArray(response.body.students)
    );
    response = await request("GET", "/students/000000000000000000000000", { token: memberToken });
    check(
        "member reaches the not-found handler instead of being forbidden",
        response.status === 404
    );
    response = await request("GET", "/students/grades", { token: memberToken });
    check("member can read grade filters", response.status === 200 && Array.isArray(response.body.grades));
    response = await request("POST", "/students", {
        token: memberToken,
        body: { name: "Member Created", age: 15, grade: "10" },
    });
    check(
        "non-admin member cannot create a student",
        response.status === 403 && response.body?.code === "FORBIDDEN"
    );
    response = await request("PUT", "/students/000000000000000000000000", {
        token: memberToken,
        body: { name: "Member Edited" },
    });
    check("non-admin member cannot update a student", response.status === 403);
    response = await request("DELETE", "/students/000000000000000000000000", {
        token: memberToken,
    });
    check("non-admin member cannot delete a student", response.status === 403);
    response = await request("GET", "/students/export", { token: memberToken });
    check("non-admin user cannot export student records", response.status === 403);
    response = await request("GET", "/stats/dashboard", { token: memberToken });
    check(
        "member can read dashboard analytics (view-only, no activity feed)",
        response.status === 200 &&
            "totals" in response.body &&
            Array.isArray(response.body.recentActivity) &&
            response.body.recentActivity.length === 0
    );
    response = await request("GET", "/activity", { token: memberToken });
    check("non-admin user cannot read activity that contains student data", response.status === 403);
    response = await request("PATCH", "/auth/profile", {
        token: memberToken,
        body: { name: "Smoke Tester", role: "admin" },
    });
    check("profile updates cannot promote the signed-in user", response.status === 200 && response.body.user.role === "user");

    response = await request("POST", "/auth/register", {
        body: { name: "Duplicate", email, password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    check("duplicate email is rejected with 409", response.status === 409);

    response = await request("POST", "/auth/register", {
        body: { name: "Duplicate", email: email.toUpperCase(), password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    check("email uniqueness is case-insensitive", response.status === 409);

    response = await request("POST", "/auth/register", {
        body: { name: "Short", email: `short-${Date.now()}@example.com`, password: "tiny", instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    check(
        "short password is rejected",
        response.status === 400 && response.body.errors[0].field === "password"
    );

    response = await request("POST", "/auth/register", {
        body: { name: "Bad Email", email: "not-an-email", password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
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
            instituteMode: "join",
            inviteCode: smokeInstituteCode,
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

    await setSmokeUserRole(email, "faculty");
    response = await request("POST", "/auth/login", { body: { email, password: PASSWORD } });
    const facultyToken = response.body?.token;
    response = await request("GET", "/students", { token: facultyToken });
    check(
        "faculty role can list student records (view-only)",
        response.status === 200 && Array.isArray(response.body.students)
    );
    response = await request("GET", "/students/000000000000000000000000", { token: facultyToken });
    check("faculty role reaches the not-found handler on a missing profile", response.status === 404);
    response = await request("GET", "/students/grades", { token: facultyToken });
    check("faculty role can read grade filters", response.status === 200);
    response = await request("GET", "/stats/dashboard", { token: facultyToken });
    check(
        "faculty role can read dashboard analytics without the activity feed",
        response.status === 200 && Array.isArray(response.body.recentActivity) && response.body.recentActivity.length === 0
    );
    response = await request("POST", "/students", {
        token: facultyToken,
        body: { name: "Faculty Created", age: 15, grade: "10" },
    });
    check("faculty role cannot create or change student records", response.status === 403);

    await setSmokeUserRole(email, "student");
    response = await request("POST", "/auth/login", { body: { email, password: PASSWORD } });
    const studentToken = response.body?.token;
    response = await request("GET", "/students", { token: studentToken });
    check(
        "student role can list student records (view-only)",
        response.status === 200 && Array.isArray(response.body.students)
    );
    response = await request("GET", "/students/000000000000000000000000", { token: studentToken });
    check("student role reaches the not-found handler on a missing profile", response.status === 404);
    response = await request("GET", "/stats/dashboard", { token: studentToken });
    check(
        "student role can read dashboard analytics without the activity feed",
        response.status === 200 && Array.isArray(response.body.recentActivity) && response.body.recentActivity.length === 0
    );
    response = await request("PUT", "/students/000000000000000000000000", {
        token: studentToken,
        body: { name: "Student Edited" },
    });
    check("student role cannot edit records", response.status === 403);
    response = await request("DELETE", "/students/000000000000000000000000", {
        token: studentToken,
    });
    check("student role cannot delete records", response.status === 403);
    response = await request("GET", "/students/export", { token: studentToken });
    check("student role cannot download an export", response.status === 403);

    await setSmokeUserRole(email, "admin");
    response = await request("POST", "/auth/login", {
        body: { email: email.toUpperCase(), password: PASSWORD },
    });
    check(
        "login works with differently-cased email",
        response.status === 200 && typeof response.body.token === "string"
    );

    let token = response.body.token;
    const formerAdminToken = token;
    await setSmokeUserRole(email, "user");
    response = await request("GET", "/students/export", { token: formerAdminToken });
    check(
        "a stale admin JWT loses admin access immediately after database demotion",
        response.status === 403
    );
    response = await request("POST", "/students", {
        token: formerAdminToken,
        body: { name: "Demoted Created", age: 20, grade: "10" },
    });
    check(
        "a demoted admin loses the ability to change records immediately",
        response.status === 403 && response.body.code === "FORBIDDEN"
    );
    response = await request("GET", "/students", { token: formerAdminToken });
    check(
        "a demoted admin keeps view-only directory access",
        response.status === 200 && Array.isArray(response.body.students)
    );
    response = await request("GET", "/stats/dashboard", { token: formerAdminToken });
    check(
        "a demoted admin reads view-only analytics without the activity feed",
        response.status === 200 && Array.isArray(response.body.recentActivity) && response.body.recentActivity.length === 0
    );
    await setSmokeUserRole(email, "admin");
    response = await request("POST", "/auth/login", { body: { email, password: PASSWORD } });
    token = response.body.token;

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
        headers: { Authorization: `bearer ${token}` },
    });
    check("Bearer scheme is case-insensitive for an authorized admin", response.status === 200);

    // --- student CRUD ------------------------------------------------------
    response = await request("POST", "/students", {
        token,
        body: { name: "Alice Johnson", age: 15, grade: "10" },
    });
    check(
        "basic student creation still works and generates an ID/status",
        response.status === 201 && response.body._id &&
            /^STU-\d{4}-[A-F0-9]{10}$/.test(response.body.admissionInfo?.studentId) &&
            response.body.admissionInfo?.enrollmentStatus === "active"
    );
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

    const customStudentId = `COL-${Date.now()}`;
    response = await request("POST", "/students", {
        token,
        body: {
            name: "Detailed Profile Student",
            age: 19,
            grade: "Year 2",
            personalInfo: {
                dateOfBirth: "2006-04-15",
                gender: "Female",
                bloodGroup: "O+",
                email: "profile-student@example.edu",
                phone: "+1 (555) 010-1234",
                address: "12 College Road",
                city: "Boston",
                state: "MA",
                postalCode: "02110",
            },
            guardianInfo: {
                name: "Taylor Guardian",
                relationship: "Parent",
                phone: "+1 555 010 1111",
                email: "guardian@example.com",
                occupation: "Teacher",
            },
            admissionInfo: {
                studentId: customStudentId,
                rollNumber: "R-204",
                registrationNumber: "REG-2026-204",
                admissionDate: "2025-08-20",
                admissionType: "Regular",
                enrollmentStatus: "active",
            },
            academicInfo: {
                department: "School of Computing",
                degree: "Bachelor of Science",
                course: "Computer Science",
                specialization: "Systems",
                admissionBatch: "2025-2029",
                academicYear: "2026-2027",
                yearOfStudy: 2,
                currentSemester: "Fall 2026",
                section: "A",
                advisor: "Dr. Example",
            },
        },
    });
    check(
        "complete optional student profile creates with validated nested records",
        response.status === 201 && response.body.personalInfo?.email === "profile-student@example.edu" &&
            response.body.guardianInfo?.name === "Taylor Guardian" &&
            response.body.admissionInfo?.studentId === customStudentId &&
            response.body.academicInfo?.yearOfStudy === 2
    );
    const detailedStudentId = response.body._id;

    response = await request("GET", `/students/${detailedStudentId}`, { token });
    check(
        "administrator can read the complete personal, guardian, admission and academic profile",
        response.status === 200 &&
            response.body.personalInfo?.email === "profile-student@example.edu" &&
            response.body.guardianInfo?.name === "Taylor Guardian" &&
            response.body.admissionInfo?.studentId === customStudentId &&
            response.body.academicInfo?.department === "School of Computing"
    );

    response = await request("PUT", `/students/${detailedStudentId}`, {
        token,
        body: { personalInfo: { city: "Cambridge" } },
    });
    check(
        "partial nested profile update preserves unspecified contact fields",
        response.status === 200 && response.body.personalInfo?.city === "Cambridge" &&
            response.body.personalInfo?.email === "profile-student@example.edu"
    );

    response = await request("PUT", `/students/${detailedStudentId}`, {
        token,
        body: { guardianInfo: { email: "" } },
    });
    check(
        "blank optional nested fields can be cleared",
        response.status === 200 && !response.body.guardianInfo?.email
    );

    response = await request("POST", "/students", {
        token,
        body: {
            name: "Invalid Profile Email",
            age: 20,
            grade: "Year 2",
            personalInfo: { email: "not-an-email" },
        },
    });
    check(
        "invalid optional profile email is rejected at the correct field",
        response.status === 400 && response.body.errors.some((error) => error.field === "personalInfo.email")
    );

    response = await request("POST", "/students", {
        token,
        body: {
            name: "Future Birth Date",
            age: 20,
            grade: "Year 2",
            personalInfo: { dateOfBirth: "2999-01-01" },
        },
    });
    check(
        "future date of birth is rejected",
        response.status === 400 && response.body.errors.some((error) => error.field === "personalInfo.dateOfBirth")
    );

    response = await request("POST", "/students", {
        token,
        body: {
            name: "Duplicate Student ID",
            age: 20,
            grade: "Year 2",
            admissionInfo: { studentId: customStudentId },
        },
    });
    check(
        "duplicate student IDs are rejected with a conflict",
        response.status === 409 && response.body.code === "DUPLICATE_STUDENT_ID"
    );

    response = await request("GET", `/students?search=${encodeURIComponent(customStudentId)}`, { token });
    check(
        "student list search finds a student by its student ID",
        response.status === 200 && response.body.students.some((student) => student._id === detailedStudentId)
    );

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
        body: { name: "Second User", email: secondEmail, password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    check("second account registers", response.status === 201);
    const secondToken = response.body?.token;
    const secondUserId = response.body?.user?.id;

    response = await request("GET", "/auth/me", { token: secondToken });
    check(
        "member can still read their own account",
        response.status === 200 &&
            response.body.user.email === secondEmail &&
            response.body.user.role === "user"
    );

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

    response = await request("POST", "/auth/password/otp", { token, body: {} });
    check(
        "password change starts by emailing a code (dev mode returns it)",
        response.status === 200 && typeof response.body.devOtp === "string"
    );
    const changeCode = response.body?.devOtp;

    response = await request("POST", "/auth/password/otp", { token, body: {} });
    check(
        "requesting another code too soon hits the resend cooldown",
        response.status === 429 && response.body.code === "OTP_COOLDOWN"
    );

    response = await request("POST", "/auth/password/verify", {
        token,
        body: { code: wrongCodeFor(changeCode), newPassword: NEW_PASSWORD },
    });
    check(
        "a wrong verification code is rejected",
        response.status === 401 && response.body.code === "OTP_INVALID"
    );

    response = await request("POST", "/auth/password/verify", {
        token,
        body: { code: changeCode, newPassword: NEW_PASSWORD },
    });
    check("password change succeeds with the emailed code", response.status === 200);

    response = await request("POST", "/auth/password/verify", {
        token,
        body: { code: changeCode, newPassword: "yet-another-passphrase" },
    });
    check(
        "a verification code is single-use",
        response.status === 401 && response.body.code === "OTP_INVALID"
    );

    response = await request("POST", "/auth/login", {
        body: { email, password: NEW_PASSWORD },
    });
    check("login works with the new password", response.status === 200);

    response = await request("POST", "/auth/login", {
        body: { email, password: PASSWORD },
    });
    check("old password no longer works", response.status === 401);

    response = await request("GET", "/auth/users", { token: secondToken });
    check(
        "non-admin cannot list users",
        response.status === 403 && response.body.code === "FORBIDDEN"
    );
    response = await request("GET", "/auth/users", { token });
    check("admin can list users", response.status === 200 && Array.isArray(response.body.users));

    // --- forgot password: emailed code, no session required --------------
    const forgotEmail = `forgot-${Date.now()}@example.com`;
    response = await request("POST", "/auth/register", {
        body: { name: "Forgot User", email: forgotEmail, password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    check("forgot-flow account registers", response.status === 201);
    const forgotToken = response.body?.token;

    response = await request("POST", "/auth/password/forgot", {
        body: { email: `unknown-${Date.now()}@example.com` },
    });
    check(
        "password reset stays generic for unknown emails (no code leaks)",
        response.status === 200 && !("devOtp" in response.body)
    );

    response = await request("POST", "/auth/password/forgot", { body: { email: forgotEmail } });
    check(
        "password reset emails a code for a real account",
        response.status === 200 && typeof response.body.devOtp === "string"
    );
    const resetCode = response.body?.devOtp;

    response = await request("POST", "/auth/password/forgot", { body: { email: forgotEmail } });
    check(
        "password reset respects the resend cooldown without revealing the account",
        response.status === 200 && !("devOtp" in response.body)
    );

    response = await request("POST", "/auth/password/reset", {
        body: { email: forgotEmail, code: wrongCodeFor(resetCode), newPassword: NEW_PASSWORD },
    });
    check(
        "a wrong reset code is rejected",
        response.status === 401 && response.body.code === "OTP_INVALID"
    );

    response = await request("POST", "/auth/password/reset", {
        body: { email: forgotEmail, code: resetCode, newPassword: NEW_PASSWORD },
    });
    check("password reset succeeds with the emailed code", response.status === 200);

    response = await request("POST", "/auth/login", { body: { email: forgotEmail, password: NEW_PASSWORD } });
    check(
        "login works with the reset password",
        response.status === 200 && typeof response.body.token === "string"
    );

    response = await request("POST", "/auth/login", { body: { email: forgotEmail, password: PASSWORD } });
    check("the old password no longer works after a reset", response.status === 401);

    response = await request("GET", "/auth/me", { token: forgotToken });
    check(
        "password reset revokes every existing session",
        response.status === 401 && response.body.code === "TOKEN_REVOKED"
    );

    // --- OTP brute-force protection --------------------------------------
    const lockEmail = `lock-${Date.now()}@example.com`;
    response = await request("POST", "/auth/register", {
        body: { name: "Lock User", email: lockEmail, password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    check("lockout-flow account registers", response.status === 201);
    const lockToken = response.body?.token;

    response = await request("POST", "/auth/password/otp", { token: lockToken, body: {} });
    check("lockout account receives a code", response.status === 200 && typeof response.body.devOtp === "string");
    const lockCode = response.body?.devOtp;

    let lastLockStatus = 0;
    let lastLockCode = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
        response = await request("POST", "/auth/password/verify", {
            token: lockToken,
            body: { code: wrongCodeFor(lockCode), newPassword: NEW_PASSWORD },
        });
        lastLockStatus = response.status;
        lastLockCode = response.body?.code;
    }
    check(
        "too many wrong codes lock the verification code",
        lastLockStatus === 401 && lastLockCode === "OTP_LOCKED"
    );

    response = await request("POST", "/auth/password/verify", {
        token: lockToken,
        body: { code: lockCode, newPassword: NEW_PASSWORD },
    });
    check(
        "a locked code fails even when the digits are correct",
        response.status === 401 && response.body.code === "OTP_INVALID"
    );

    // --- sessions: logout / revocation / logout-all ------------------------
    const sessionEmail = `session-${Date.now()}@example.com`;
    response = await request("POST", "/auth/register", {
        body: { name: "Session User", email: sessionEmail, password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    check("session test account registers", response.status === 201);
    const sessionUserId = response.body?.user?.id;
    const sessionTokenA = response.body?.token;

    response = await request("POST", "/auth/login", { body: { email: sessionEmail, password: PASSWORD } });
    const sessionTokenB = response.body?.token;
    response = await request("GET", "/auth/me", { token: sessionTokenB });
    check(
        "a second login creates another working session",
        response.status === 200 && response.body.user.email === sessionEmail
    );

    response = await request("POST", "/auth/login", { body: { email: sessionEmail, password: PASSWORD } });
    const sessionTokenC = response.body?.token;

    response = await request("POST", "/auth/logout", { token: sessionTokenA });
    check(
        "logout works without entering a password again",
        response.status === 200 && response.body.message === "Logged out successfully"
    );
    response = await request("GET", "/auth/me", { token: sessionTokenA });
    check(
        "a logged-out token is revoked by the backend",
        response.status === 401 && response.body.code === "TOKEN_REVOKED"
    );
    response = await request("GET", "/auth/me", { token: sessionTokenB });
    check("logging out one session leaves the other session working", response.status === 200);

    response = await request("POST", "/auth/logout", { token: sessionTokenA });
    check("logout is idempotent for an already-revoked token", response.status === 200);

    response = await request("POST", "/auth/password/otp", { token: sessionTokenB, body: {} });
    check(
        "session user can request a password code",
        response.status === 200 && typeof response.body.devOtp === "string"
    );
    response = await request("POST", "/auth/password/verify", {
        token: sessionTokenB,
        body: { code: response.body?.devOtp, newPassword: NEW_PASSWORD },
    });
    check("session user password change succeeds", response.status === 200);
    response = await request("GET", "/auth/me", { token: sessionTokenC });
    check(
        "password change revokes the account's other sessions",
        response.status === 401 && response.body.code === "TOKEN_REVOKED"
    );
    response = await request("GET", "/auth/me", { token: sessionTokenB });
    check("password change keeps the current session working", response.status === 200);

    response = await request("POST", "/auth/login", { body: { email: sessionEmail, password: NEW_PASSWORD } });
    const sessionTokenD = response.body?.token;
    response = await request("GET", "/auth/me", { token: sessionTokenD });
    check("login with the new password issues a fresh working session", response.status === 200);

    response = await request("POST", "/auth/logout-all", {
        token: sessionTokenB,
        body: { userId: secondUserId, sessionId: "foreign-session-id" },
    });
    check(
        "logout-all succeeds for the signed-in user",
        response.status === 200 && response.body.message === "Logged out from all sessions"
    );
    const afterLogoutAllB = await request("GET", "/auth/me", { token: sessionTokenB });
    const afterLogoutAllD = await request("GET", "/auth/me", { token: sessionTokenD });
    check(
        "logout-all revokes every session belonging to the user",
        afterLogoutAllB.status === 401 && afterLogoutAllB.body.code === "TOKEN_REVOKED" &&
            afterLogoutAllD.status === 401 && afterLogoutAllD.body.code === "TOKEN_REVOKED"
    );
    response = await request("GET", "/auth/me", { token: secondToken });
    check("logout-all cannot revoke another user's session", response.status === 200);

    response = await request("POST", "/auth/login", { body: { email: sessionEmail, password: NEW_PASSWORD } });
    const sessionTokenE = response.body?.token;
    response = await request("GET", "/auth/me", { token: sessionTokenE });
    check("logging in again after logout-all works", response.status === 200);

    const expiredLogoutToken = jwt.sign(
        { id: sessionUserId, role: "user", sid: crypto.randomBytes(32).toString("base64url") },
        JWT_SECRET,
        { expiresIn: -10 }
    );
    response = await request("POST", "/auth/logout", { token: expiredLogoutToken });
    check("logout with an expired token still succeeds safely", response.status === 200);

    response = await request("POST", "/auth/logout", { token: "garbage.token.value" });
    check("logout with a malformed token is rejected", response.status === 401 && response.body.code === "TOKEN_INVALID");

    await updateSmokeUser(sessionEmail, { $set: { disabledAt: new Date() } });
    response = await request("GET", "/auth/me", { token: sessionTokenE });
    check(
        "a disabled account cannot keep using an active session",
        response.status === 401 && response.body.code === "ACCOUNT_DISABLED"
    );
    await updateSmokeUser(sessionEmail, { $set: { disabledAt: null } });
    response = await request("GET", "/auth/me", { token: sessionTokenE });
    check("re-enabling the account restores its session", response.status === 200);

    const deletedEmail = `deleted-${Date.now()}@example.com`;
    response = await request("POST", "/auth/register", {
        body: { name: "Deleted User", email: deletedEmail, password: PASSWORD, instituteMode: "join", inviteCode: smokeInstituteCode },
    });
    const deletedToken = response.body?.token;
    await deleteSmokeUser(deletedEmail);
    response = await request("GET", "/auth/me", { token: deletedToken });
    check(
        "a deleted account cannot keep using its token",
        response.status === 401 && response.body.code === "USER_NOT_FOUND"
    );
    response = await request("GET", "/students", { token: deletedToken });
    check(
        "a deleted account cannot access student records",
        response.status === 401 && response.body.code === "USER_NOT_FOUND"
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

    response = await request("GET", `/students/${searchId}`, { token: secondToken });
    check(
        "member can open a student's full profile (view-only)",
        response.status === 200 &&
            response.body.name === uniqueName &&
            response.body.age === 19
    );

    response = await request("PUT", `/students/${searchId}`, {
        token: secondToken,
        body: { name: "Member Tried To Rename" },
    });
    check(
        "member cannot change a student's profile",
        response.status === 403 && response.body.code === "FORBIDDEN"
    );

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

    response = await request("GET", "/activity?page=1&limit=100", { token });
    const activityPages = [response.body.items || []];
    const activityTotalPages = response.body.pagination?.totalPages || 1;
    for (let page = 2; page <= activityTotalPages; page += 1) {
        const pageResponse = await request("GET", `/activity?page=${page}&limit=100`, { token });
        if (pageResponse.status === 200 && Array.isArray(pageResponse.body.items)) {
            activityPages.push(pageResponse.body.items);
        }
    }
    const actions = activityPages.flat().map((i) => i.action);
    check("student creation was logged", actions.includes("student.create"));
    check("login was logged", actions.includes("auth.login"), `total=${response.body.pagination?.total} pages=${activityTotalPages} actions=${JSON.stringify(actions)}`);
    check("password change was logged", actions.includes("user.password_change"));
    check("password reset was logged", actions.includes("user.password_reset"));

    // --- multi-tenancy: institutes are fully isolated --------------------
    const outsiderEmail = `outsider-${Date.now()}@example.com`;
    response = await request("POST", "/auth/register", {
        body: {
            name: "Outsider",
            email: outsiderEmail,
            password: PASSWORD,
            instituteMode: "create",
            instituteName: "Other Institute",
        },
    });
    check(
        "a second institute can be created by registering",
        response.status === 201 &&
            response.body.user?.role === "admin" &&
            response.body.user?.instituteName === "Other Institute"
    );
    const outsiderToken = response.body?.token;

    response = await request("GET", "/students", { token: outsiderToken });
    check(
        "another institute's admin sees an empty student list",
        response.status === 200 && response.body.pagination.total === 0
    );

    response = await request("GET", `/students/${searchId}`, { token: outsiderToken });
    check("another institute cannot open our student by id", response.status === 404);

    response = await request("PUT", `/students/${searchId}`, {
        token: outsiderToken,
        body: { name: "Hijacked Name" },
    });
    check("another institute cannot edit our student", response.status === 404);

    response = await request("DELETE", `/students/${searchId}`, { token: outsiderToken });
    check("another institute cannot delete our student", response.status === 404);

    response = await request("GET", "/stats/dashboard", { token: outsiderToken });
    check(
        "another institute's dashboard stats are scoped to zero",
        response.status === 200 && response.body.totals.students === 0
    );

    response = await request("GET", "/students/grades", { token: outsiderToken });
    check(
        "another institute's grade filter is empty",
        response.status === 200 && Array.isArray(response.body.grades) && response.body.grades.length === 0
    );

    response = await request("GET", "/auth/users", { token: outsiderToken });
    check(
        "another institute's admin lists only their own users",
        response.status === 200 &&
            response.body.users.some((u) => u.email === outsiderEmail) &&
            response.body.users.every((u) => u.email !== email)
    );

    response = await request("GET", "/activity", { token: outsiderToken });
    check(
        "another institute's activity log contains none of our events",
        response.status === 200 && response.body.items.every((i) => i.user?.email !== email)
    );

    const mainStudent = await request("GET", `/students/${searchId}`, { token });
    const sharedStudentId = mainStudent.body?.admissionInfo?.studentId;
    response = await request("POST", "/students", {
        token: outsiderToken,
        body: { name: "Outsider Student", age: 16, grade: "10", admissionInfo: { studentId: sharedStudentId } },
    });
    check(
        "the same student ID can exist in two institutes",
        response.status === 201 && response.body?.admissionInfo?.studentId === sharedStudentId
    );

    response = await request("POST", "/auth/register", {
        body: {
            name: "Bad Code",
            email: `badcode-${Date.now()}@example.com`,
            password: PASSWORD,
            instituteMode: "join",
            inviteCode: "NOPE1234",
        },
    });
    check(
        "joining with an unknown invite code is rejected",
        response.status === 400 && response.body.errors?.[0]?.field === "inviteCode"
    );

    response = await request("PATCH", "/auth/institute", {
        token: memberToken,
        body: { name: "Member Rename Attempt" },
    });
    check("a non-admin member cannot rename the institute", response.status === 403);

    response = await request("PATCH", "/auth/institute", {
        token: outsiderToken,
        body: { name: "Renamed Institute" },
    });
    check(
        "an institute admin can rename their own institute",
        response.status === 200 && response.body.institute?.name === "Renamed Institute"
    );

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

    await testOAuthIdentityPersistence();

    // --- cleanup -----------------------------------------------------------
    await request("DELETE", `/students/${studentId}`, { token });
    await request("DELETE", `/students/${injectedId}`, { token });
    await request("DELETE", `/students/${detailedStudentId}`, { token });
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
