#!/usr/bin/env node
/*
 * End-to-end UI test using headless Chrome over the DevTools Protocol.
 * No dependencies: uses Node's built-in fetch + WebSocket.
 *
 * Prerequisites:
 *   1. `npm run build` (the API serves client/dist)
 *   2. A running API on E2E_BASE_URL (default http://127.0.0.1:8124)
 *      pointed at the E2E database (default .../student_manager_e2e)
 *
 * The e2e database is dropped at the start of every run so results are
 * deterministic. Usage: node scripts/e2e-browser-test.js
 */
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:8124";
const MONGO_URI = process.env.E2E_MONGO_URI || "mongodb://127.0.0.1:27017/student_manager_e2e";
const DEBUG_PORT = Number(process.env.E2E_DEBUG_PORT) || 9433;
const TIMEOUT = Number(process.env.E2E_TIMEOUT) || 15000;

const CHROME_CANDIDATES = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

let passed = 0;
const failures = [];

function check(name, condition, detail) {
    if (condition) {
        passed += 1;
        console.log(`  PASS  ${name}`);
        return true;
    }
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` - ${detail}` : ""}`);
    return false;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function findChrome() {
    for (const candidate of CHROME_CANDIDATES) {
        if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error("No Chrome/Edge installation found for the E2E test.");
}

// --- CDP plumbing -------------------------------------------------------

function createCdp(ws) {
    let nextId = 0;
    const pending = new Map();
    const listeners = [];

    ws.addEventListener("message", (event) => {
        let msg;
        try {
            msg = JSON.parse(event.data);
        } catch {
            return;
        }

        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message));
            else resolve(msg.result);
        } else if (msg.method) {
            for (const listener of listeners) listener(msg.method, msg.params || {});
        }
    });

    return {
        send(method, params = {}) {
            const id = (nextId += 1);
            ws.send(JSON.stringify({ id, method, params }));
            return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
        },
        on(listener) {
            listeners.push(listener);
        },
    };
}

async function waitForDevTools() {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
            if (res.ok) return;
        } catch {
            // not up yet
        }
        await sleep(250);
    }
    throw new Error("Chrome DevTools endpoint did not start.");
}

async function newPageTarget(url) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(
                `http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(url)}`,
                { method: "PUT" }
            );
            if (res.ok) return await res.json();
        } catch {
            // retry
        }
        await sleep(250);
    }
    throw new Error("Could not create a page target.");
}

// --- Page helpers -------------------------------------------------------

function makeHelpers(session) {
    const evaluate = async (expression) => {
        const result = await session.send("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true,
        });

        if (result.exceptionDetails) {
            const description =
                (result.exceptionDetails.exception &&
                    result.exceptionDetails.exception.description) ||
                result.exceptionDetails.text;
            throw new Error(`evaluate failed: ${description}`);
        }

        return result.result ? result.result.value : undefined;
    };

    const waitFor = async (expression, timeout = TIMEOUT) => {
        const deadline = Date.now() + timeout;
        let lastError = null;

        while (Date.now() < deadline) {
            try {
                if (await evaluate(expression)) return true;
            } catch (err) {
                lastError = err;
            }
            await sleep(120);
        }

        throw new Error(
            `Timed out waiting for: ${expression}${lastError ? ` (last error: ${lastError.message})` : ""}`
        );
    };

    const setNativeValue = async (selector, value) => {
        const ok = await evaluate(`(() => {
            const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) return false;
            const proto = el.tagName === "SELECT" ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            return true;
        })()`);
        if (!ok) throw new Error(`setNativeValue: no element for ${selector}`);
    };

    const click = (selector) =>
        evaluate(`(() => {
            const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) return false;
            el.click();
            return true;
        })()`);

    const clickByText = (text, scope = "button, a") =>
        evaluate(`(() => {
            const el = [...document.querySelectorAll(${JSON.stringify(scope)})]
                .find((node) => node.textContent.trim() === ${JSON.stringify(text)});
            if (!el) return false;
            el.click();
            return true;
        })()`);

    const navigate = async (url) => {
        await session.send("Page.navigate", { url });
    };

    const text = (selector) =>
        evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ""`);

    const snapshot = async () => {
        try {
            const info = await evaluate(`(() => ({
                url: location.href,
                ready: document.readyState,
                body: (document.body.textContent || "").replace(/\\s+/g, " ").slice(0, 400),
                rows: document.querySelectorAll("table.table tbody tr").length,
                cards: document.querySelectorAll(".stat-card__value").length,
                toasts: [...document.querySelectorAll(".toast")].map((t) => t.textContent)
            }))()`);
            return JSON.stringify(info);
        } catch (err) {
            return `snapshot failed: ${err.message}`;
        }
    };

    return { evaluate, waitFor, setNativeValue, click, clickByText, navigate, text, snapshot };
}

// --- Test steps ---------------------------------------------------------

async function connectToE2eDatabase(callback) {
    const mongoose = require("mongoose");
    await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    try {
        return await callback(mongoose.connection.db);
    } finally {
        await mongoose.disconnect();
    }
}

async function resetE2eDatabase() {
    await connectToE2eDatabase((db) => db.dropDatabase());
    console.log(`Fresh e2e database: ${MONGO_URI}\n`);
}

async function promoteE2eAdmin(email) {
    return connectToE2eDatabase((db) =>
        db.collection("users").updateOne({ email }, { $set: { role: "admin" } })
    );
}

async function run() {
    await resetE2eDatabase();

    const chromePath = findChrome();
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-e2e-profile-"));
    const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-e2e-downloads-"));

    const chrome = spawn(
        chromePath,
        [
            "--headless=new",
            `--remote-debugging-port=${DEBUG_PORT}`,
            `--user-data-dir=${profileDir}`,
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-gpu",
            "--window-size=1440,1000",
            "about:blank",
        ],
        { stdio: "ignore", windowsHide: true }
    );

    let session = null;
    let ws = null;
    const pageErrors = [];

    // Every step is isolated: a failure records diagnostics and the run
    // continues, so one broken flow does not hide the rest.
    const step = async (name, fn) => {
        try {
            await fn();
        } catch (err) {
            const snap = await h.snapshot();
            check(name, false, `${err.message} | page: ${snap}`);
        }
    };

    let h = null;

    try {
        await waitForDevTools();
        const target = await newPageTarget(`${BASE}/login`);

        ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
            ws.addEventListener("open", resolve, { once: true });
            ws.addEventListener("error", reject, { once: true });
        });

        session = createCdp(ws);
        h = makeHelpers(session);

        await session.send("Page.enable");
        await session.send("Runtime.enable");
        await session.send("Log.enable");

        session.on((method, params) => {
            if (method === "Runtime.exceptionThrown") {
                const desc =
                    (params.exceptionDetails &&
                        params.exceptionDetails.exception &&
                        params.exceptionDetails.exception.description) ||
                    "unknown exception";
                pageErrors.push(`exception: ${desc}`);
            }
            if (method === "Runtime.consoleAPICalled" && params.type === "error") {
                const args = (params.args || [])
                    .map((a) => a.value || a.description || "")
                    .join(" ");
                pageErrors.push(`console.error: ${args}`);
            }
            if (method === "Log.entryAdded" && params.entry && params.entry.level === "error") {
                const url = params.entry.url || "";
                const entryText = params.entry.text || "";
                const expectedExpiredTicket = url.includes("/auth/oauth/exchange");
                // The wrong-OTP scenario intentionally produces a handled 401
                // from POST /auth/password/verify; the UI check itself
                // verifies the field error and that the session is kept.
                const expectedBadPassword = url.includes("/auth/password");
                // The not-found checks deliberately fetch a student id that
                // does not exist; the page renders its own404 state.
                const expectedMissingStudent = url.includes("/students/000000000000000000000000");
                if (
                    !url.includes("favicon") &&
                    !entryText.includes("favicon") &&
                    !expectedExpiredTicket &&
                    !expectedBadPassword &&
                    !expectedMissingStudent
                ) {
                    pageErrors.push(`log: ${entryText} (${url})`);
                }
            }
        });

        try {
            await session.send("Page.setDownloadBehavior", {
                behavior: "allow",
                downloadPath: downloadDir,
            });
        } catch {
            // unsupported protocol - the CSV check reports a plain failure
        }
        try {
            await session.send("Browser.enable");
        } catch {
            // Enable is optional; setDownloadBehavior below still applies.
        }
        try {
            // Newer Chrome headless builds route downloads through the
            // Browser domain; set both so the CSV check is not flaky.
            await session.send("Browser.setDownloadBehavior", {
                behavior: "allow",
                downloadPath: downloadDir,
                eventsEnabled: true,
            });
        } catch {
            // Page.setDownloadBehavior above is the fallback.
        }

        const email = `e2e-${Date.now()}@example.com`;
        const password = "e2e-password-123";

        // 1. Login page renders -------------------------------------------
        await step("login page renders", async () => {
            await h.waitFor(`document.querySelector("#auth-email") !== null`);
            await h.waitFor(`document.querySelector(".auth-card")?.dataset.oauthReady === "true"`);
            check("login page renders", true);
            const configured = await h.evaluate(
                `fetch("/auth/oauth/providers").then((r) => r.json()).then((data) => data.providers)`
            );
            const rendered = await h.evaluate(`({
                google: Boolean(document.querySelector('.oauth-button__google')),
                github: [...document.querySelectorAll('.oauth-button')].some((button) => button.textContent.includes('GitHub'))
            })`);
            check(
                "login only renders OAuth buttons for configured providers",
                rendered.google === configured.google && rendered.github === configured.github,
                JSON.stringify({ configured, rendered })
            );
        });

        // 2. Registration: creating an institute makes the creator its
        //    admin; joining with the invite code stays a non-admin member
        //    with a read-only view of students, stats and reports while
        //    every mutation stays administrator-only. Promotions are
        //    direct DB setup (no UI or API path grants admin).
        let instituteCodeForE2e = null;
        await step("non-admin registration gets a read-only view", async () => {
            const creatorEmail = `e2e-creator-${Date.now()}@example.com`;
            await h.clickByText("Create account", '[role="tab"]');
            await h.waitFor(`document.querySelector("#auth-name") !== null && document.querySelector("#auth-institute-name") !== null`);
            await h.setNativeValue("#auth-name", "E2E Creator");
            await h.setNativeValue("#auth-institute-name", "E2E Institute");
            await h.setNativeValue("#auth-email", creatorEmail);
            await h.setNativeValue("#auth-password", password);
            await h.click(".auth-card .btn--block");
            await h.waitFor(
                `location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`,
                45000
            );
            check("institute creator lands on the dashboard as its admin", true);
            instituteCodeForE2e = await h.evaluate(
                `JSON.parse(localStorage.getItem("sm_user") || "{}").instituteCode`
            );
            if (!instituteCodeForE2e) throw new Error("creator session did not expose the institute invite code");
            await h.navigate(`${BASE}/users`);
            await h.waitFor(
                `location.pathname === "/users" && document.body.textContent.includes("Your institute") && document.body.textContent.includes(${JSON.stringify(instituteCodeForE2e)})`
            );
            check("admin sees the institute invite code on the users page", true);

            await h.click('button[aria-label="Account menu"]');
            await h.waitFor(`document.querySelector(".user-menu") !== null`);
            await h.clickByText("Log out", ".user-menu button");
            await h.waitFor(`location.pathname === "/login" && document.querySelector("#auth-email") !== null`);

            await h.clickByText("Create account", '[role="tab"]');
            await h.waitFor(`document.querySelector("#auth-name") !== null`);
            await h.clickByText("Join institute", '[role="tab"]');
            await h.waitFor(`document.querySelector("#auth-institute-code") !== null`);
            // Fill the late-mounted code input FIRST, then the others, and
            // give React time to flush before submitting: filling it last
            // races the submit handler's state snapshot in headless Chrome.
            await h.setNativeValue("#auth-institute-code", instituteCodeForE2e);
            await h.setNativeValue("#auth-name", "E2E Tester");
            await h.setNativeValue("#auth-email", email);
            await h.setNativeValue("#auth-password", password);
            await sleep(800);
            await h.click(".auth-card .btn--block");
            await h.waitFor(
                `location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`,
                45000
            );
            check("new registration lands on the view-only dashboard and does not grant admin access", true);
            const links = await h.evaluate(
                `[...document.querySelectorAll(".topbar__nav .topbar__link")].map((link) => link.textContent.trim())`
            );
            check(
                "non-admin navigation exposes only Dashboard, Students, Reports and Profile",
                JSON.stringify(links) === JSON.stringify(["Dashboard", "Students", "Reports", "Profile"]),
                JSON.stringify(links)
            );
            await h.navigate(`${BASE}/students`);
            await h.waitFor(`location.pathname === "/students"`);
            const directoryEmpty = await h.evaluate(
                `document.body.textContent.includes("Administrator access required") === false`
            );
            check("member can open the student directory (view-only)", directoryEmpty);
            await h.navigate(`${BASE}/students/000000000000000000000000`);
            await h.waitFor(
                `location.pathname === "/students/000000000000000000000000" &&
                 document.body.textContent.includes("Student not found")`
            );
            check("member opening a missing student sees the not-found state, not access denied", true);
            await h.navigate(`${BASE}/students/new`);
            await h.waitFor(`location.pathname === "/access-denied" && document.body.textContent.includes("Administrator access required")`);
            check("new member cannot open the create-student form", true);
            await h.navigate(`${BASE}/activity`);
            await h.waitFor(`location.pathname === "/access-denied" && document.body.textContent.includes("Administrator access required")`);
            check("new member cannot open the activity log", true);
            await h.navigate(`${BASE}/users`);
            await h.waitFor(`location.pathname === "/access-denied" && document.body.textContent.includes("Administrator access required")`);
            check("new member cannot open the users page", true);
            await h.navigate(`${BASE}/profile`);
            await h.waitFor(`location.pathname === "/profile" && document.querySelector("#profile-name") !== null`);
            check(
                "member profile page shows no student records",
                await h.evaluate(
                    `document.querySelectorAll("table.table tbody tr").length === 0 &&
                     document.querySelector('input[aria-label="Search students"]') === null`
                )
            );
            await h.navigate(`${BASE}/`);
            await h.waitFor(`location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`, 45000);
            check("member visiting the root dashboard sees the view-only dashboard", true);

            const result = await promoteE2eAdmin(email);
            if (result.matchedCount !== 1) throw new Error("could not promote the isolated E2E account");
            await h.click('button[aria-label="Account menu"]');
            await h.waitFor(`document.querySelector(".user-menu") !== null`);
            await h.clickByText("Log out", ".user-menu button");
            await h.waitFor(`location.pathname === "/login" && document.querySelector("#auth-email") !== null`);
            await h.setNativeValue("#auth-email", email);
            await h.setNativeValue("#auth-password", password);
            await h.click(".auth-card .btn--block");
            await h.waitFor(`location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`, 45000);
            check("authorized admin can enter the student dashboard", true);

            // Interactive cards: a pointer move over a stat card (top-right
            // area) sets the 3D tilt + spotlight CSS variables, and leaving
            // the card clears them again.
            await h.evaluate(`(() => {
                const card = document.querySelector(".stat-card");
                const rect = card.getBoundingClientRect();
                card.dispatchEvent(new PointerEvent("pointermove", {
                    bubbles: true,
                    pointerType: "mouse",
                    clientX: rect.left + rect.width * 0.85,
                    clientY: rect.top + rect.height * 0.2,
                }));
                return true;
            })()`);
            await h.waitFor(`(() => {
                const card = document.querySelector(".stat-card");
                const tiltX = parseFloat(card.style.getPropertyValue("--card-tilt-x"));
                const tiltY = parseFloat(card.style.getPropertyValue("--card-tilt-y"));
                return (
                    card.style.getPropertyValue("--card-glow") === "1" &&
                    tiltX > 0 &&
                    tiltY > 0 &&
                    card.style.getPropertyValue("--card-mx") !== "" &&
                    card.style.getPropertyValue("--card-my") !== ""
                );
            })()`);
            await h.evaluate(`(() => {
                const card = document.querySelector(".stat-card");
                card.dispatchEvent(new PointerEvent("pointerout", {
                    bubbles: true,
                    pointerType: "mouse",
                    relatedTarget: document.body,
                }));
                return true;
            })()`);
            await h.waitFor(`document.querySelector(".stat-card").style.getPropertyValue("--card-glow") === ""`);
            check("cards respond to the pointer with 3D tilt and a cursor spotlight", true);
        });

        await step("dashboard cards stack cleanly on mobile without overflow", async () => {
            await session.send("Emulation.setDeviceMetricsOverride", {
                width: 390,
                height: 844,
                deviceScaleFactor: 1,
                mobile: true,
            });
            await sleep(250);
            const mobileLayout = await h.evaluate('(() => { const grid = document.querySelector(".dashboard__grid"); const cols = grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/) : []; return { colCount: cols.length, overflow: document.documentElement.scrollWidth > window.innerWidth }; })()');
            await session.send("Emulation.clearDeviceMetricsOverride");
            await sleep(150);
            check(
                "mobile dashboard chart grid stacks to a single column with no horizontal overflow",
                mobileLayout.colCount === 1 && !mobileLayout.overflow,
                JSON.stringify(mobileLayout)
            );
        });

        await step("dashboard shows real zeros with an empty state", async () => {
            await h.waitFor(`document.body.textContent.includes("No students yet")`);
            const cardValues = await h.evaluate(
                `[...document.querySelectorAll(".stat-card__value")].map((n) => n.textContent.trim())`
            );
            check(
                "dashboard stat cards show real zeros (no mock data)",
                Array.isArray(cardValues) && cardValues.length === 4 && cardValues[0] === "0",
                JSON.stringify(cardValues)
            );
            check("dashboard shows an empty state with zero students", true);
            check(
                "empty dashboard shows a clean empty state instead of sample students",
                await h.evaluate(
                    `document.querySelector(".student-feature__empty") !== null &&
                     document.querySelector(".student-feature__student") === null`
                )
            );
        });

        await step("sidebar nav", async () => {
            const navCount = await h.evaluate(
                `document.querySelectorAll("a.sidebar__link").length`
            );
            check("admin sees the ten authorized mobile navigation links", navCount === 10, `got ${navCount}`);
        });

        // 2b. App shell: navbar search, notifications, footer help, modules -
        await step("app shell navigation and module pages", async () => {
            const links = await h.evaluate(
                `[...document.querySelectorAll(".topbar__nav .topbar__link")].map((link) => link.textContent.trim())`
            );
            check(
                "admin navbar exposes the primary modules",
                JSON.stringify(links) === JSON.stringify(["Dashboard", "Students", "Departments", "Academics", "Attendance", "Fees", "Reports"]),
                JSON.stringify(links)
            );

            await h.click('button[aria-label="Notifications"]');
            await h.waitFor(`document.querySelectorAll(".notif-panel__list li").length >= 1`);
            const notifText = await h.text(".notif-panel");
            check(
                "notifications panel shows recent system activity",
                notifText.includes("View all") && notifText.length > 20,
                notifText.slice(0, 120)
            );
            await h.click('button[aria-label="Notifications"]');

            await h.setNativeValue('input[aria-label="Search students"]', "Two");
            await h.evaluate(`document.querySelector(".topbar__search")?.requestSubmit()`);
            await h.waitFor(`location.pathname === "/students" && location.search.includes("search=Two")`);
            check("navbar search navigates to a filtered student list", true);

            await h.clickByText("Help & support", ".sims-footer button");
            await h.waitFor(`document.querySelector(".modal__title")?.textContent.includes("Help & support")`);
            check("footer help dialog opens", true);
            await h.click('button[aria-label="Close dialog"]');

            await h.navigate(`${BASE}/departments`);
            await h.waitFor(`document.body.textContent.includes("This module is not connected yet")`);
            await h.navigate(`${BASE}/academics`);
            await h.waitFor(`document.querySelector('a[href="/courses"]') !== null`);
            await h.evaluate(`document.querySelector('a[href="/courses"]').click()`);
            await h.waitFor(`location.pathname === "/courses" && document.body.textContent.includes("This module is not connected yet")`);
            await h.navigate(`${BASE}/attendance`);
            await h.waitFor(`document.body.textContent.includes("This module is not connected yet")`);
            await h.navigate(`${BASE}/fees`);
            await h.waitFor(`document.body.textContent.includes("This module is not connected yet")`);
            await h.navigate(`${BASE}/reports`);
            await h.waitFor(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes("Download CSV"))`);
            check("module placeholder pages and reports page are reachable and honest", true);
            await h.navigate(`${BASE}/`);
            await h.waitFor(`location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`);
        });

        // 3. Create two students via the UI --------------------------------
        const createStudent = async (name, age, grade, extraFields = {}) => {
            await h.evaluate(`document.querySelector('a[href="/students"]').click()`);
            await h.waitFor(`location.pathname === "/students"`);
            await h.waitFor(`document.querySelector('a[href="/students/new"]') !== null`);
            await h.evaluate(`document.querySelector('a[href="/students/new"]').click()`);
            await h.waitFor(`document.querySelector("#student-name") !== null`);
            await h.setNativeValue("#student-name", name);
            await h.setNativeValue("#student-age", age);
            await h.setNativeValue("#student-grade", grade);
            for (const [selector, value] of Object.entries(extraFields)) {
                await h.setNativeValue(selector, value);
            }
            await h.clickByText("Add student", "button[type=submit]");
            await h.waitFor(
                `location.pathname === "/students" && document.body.textContent.includes(${JSON.stringify(name)})`
            );
        };

        await step("create student (E2E Student One)", async () => {
            await createStudent("E2E Student One", "16", "10");
            check("create student (E2E Student One) through the form", true);
            await h.waitFor(
                `[...document.querySelectorAll(".toast")].some((t) => /added/i.test(t.textContent))`
            );
            const toasts = await h.evaluate(
                `[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ")`
            );
            check("success toast appears after creating a student", /added/i.test(toasts), toasts);
        });

        await step("create student (E2E Student Two)", async () => {
            await createStudent("E2E Student Two", "17", "11", {
                "#student-personalInfo-email": "student-two@example.edu",
                "#student-personalInfo-phone": "+1 555 010 2222",
                "#student-guardianInfo-name": "Guardian Two",
                "#student-admissionInfo-studentId": "COL-E2E-002",
                "#student-academicInfo-department": "School of Design",
                "#student-academicInfo-course": "Product Design",
                "#student-academicInfo-yearOfStudy": "2",
            });
            check("create student (E2E Student Two) through the form", true);
        });

        await step("student profile tabs show saved Phase 1 information", async () => {
            await h.waitFor(`document.querySelector('button[aria-label="View E2E Student Two"]') !== null`);
            const viewClicked = await h.click('button[aria-label="View E2E Student Two"]');
            if (!viewClicked) {
                const labels = await h.evaluate(`[...document.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))`);
                throw new Error(`Student view action not found: ${JSON.stringify(labels)}`);
            }
            await h.waitFor(`location.pathname.startsWith("/students/") && document.querySelector(".student-profile-tabs") !== null`);
            const tabs = await h.evaluate(
                `[...document.querySelectorAll(".student-profile-tabs__tab")].map((tab) => tab.textContent.trim())`
            );
            check(
                "profile exposes the implemented overview, personal, guardian, admission, and academic tabs",
                JSON.stringify(tabs) === JSON.stringify(["Overview", "Personal", "Guardian", "Admission", "Academic", "Results", "Attendance", "Fees", "Documents"]),
                JSON.stringify(tabs)
            );
            await h.clickByText("Personal", ".student-profile-tabs__tab");
            await h.waitFor(`document.querySelector("#student-profile-panel").textContent.includes("student-two@example.edu")`);
            await h.clickByText("Guardian", ".student-profile-tabs__tab");
            await h.waitFor(`document.querySelector("#student-profile-panel").textContent.includes("Guardian Two")`);
            await h.clickByText("Admission", ".student-profile-tabs__tab");
            await h.waitFor(`document.querySelector("#student-profile-panel").textContent.includes("COL-E2E-002")`);
            await h.clickByText("Academic", ".student-profile-tabs__tab");
            await h.waitFor(`document.querySelector("#student-profile-panel").textContent.includes("School of Design")`);
            check("saved personal, guardian, admission, and academic data render in their profile tabs", true);
            await h.clickByText("Results", ".student-profile-tabs__tab");
            await h.waitFor(`document.querySelector("#student-profile-panel").textContent.includes("not connected yet")`);
            check("results tab honestly reports that the module is not connected", true);
            await h.evaluate(`document.querySelector('a[href="/students"]').click()`);
            await h.waitFor(`location.pathname === "/students" && document.querySelectorAll("table.table tbody tr").length === 2`);
        });

        // 4. Recent student spotlight carousel --------------------------------
        await step("interactive student spotlight", async () => {
            await h.evaluate(`document.querySelector('a[href="/"]').click()`);
            await h.waitFor(`location.pathname === "/" && document.querySelector(".student-feature__student") !== null`);
            const firstName = await h.text(".student-feature__student-info strong");
            check("spotlight renders the real student from the database", firstName.length > 0, firstName);

            await h.click('button[aria-label="Next student"]');
            await h.waitFor(`document.querySelector(".student-feature__student-info strong")?.textContent !== ${JSON.stringify(firstName)}`);
            check("next control browses to another real student", true);

            const dotCount = await h.evaluate(`document.querySelectorAll(".student-feature__dot").length`);
            check("carousel exposes one dot per recent student", dotCount === 2, `got ${dotCount}`);

            await h.evaluate(`document.querySelector(".student-feature__student").click()`);
            await h.waitFor(`/^\\/students\\/[a-f0-9]+$/.test(location.pathname)`);
            check("spotlight card opens the selected student's detail page", true);
            await h.evaluate(`document.querySelector('a[href="/students"]').click()`);
            await h.waitFor(`location.pathname === "/students" && document.querySelectorAll("table.table tbody tr").length === 2`);
        });

        // 5. Table structure ------------------------------------------------
        await step("table header columns match body columns", async () => {
            await h.waitFor(`document.querySelectorAll("table.table tbody tr").length === 2`);
            const columnsAligned = await h.evaluate(`(() => {
                const headerCells = document.querySelectorAll("table.table thead th").length;
                const firstRow = document.querySelector("table.table tbody tr");
                const bodyCells = firstRow ? firstRow.querySelectorAll("td").length : 0;
                return headerCells > 0 && headerCells === bodyCells;
            })()`);
            check("table header columns match body columns", columnsAligned);
        });

        // 5. Search ---------------------------------------------------------
        await step("search filters the table", async () => {
            await h.setNativeValue('input[aria-label="Search students by name or ID"]', "Two");
            await h.waitFor(
                `document.querySelectorAll("table.table tbody tr").length === 1 &&
                 document.body.textContent.includes("E2E Student Two")`,
                8000
            );
            check("search narrows the table to one matching student", true);

            await h.setNativeValue('input[aria-label="Search students by name or ID"]', "");
            await h.waitFor(`document.querySelectorAll("table.table tbody tr").length === 2`, 8000);
            check("clearing search restores the full list", true);
        });

        // 6. Sorting --------------------------------------------------------
        await step("sort by name", async () => {
            await h.clickByText("Name", ".table__sort");
            await h.waitFor(`(() => {
                const first = document.querySelector("table.table tbody tr .table__name");
                return first && first.textContent.trim() === "E2E Student One";
            })()`);
            check("sorting by name (ascending) reorders the table", true);
        });

        // 7. Edit -----------------------------------------------------------
        await step("edit student", async () => {
            await h.click('button[aria-label="Edit E2E Student One"]');
            await h.waitFor(
                `location.pathname.includes("/edit") && document.querySelector("#student-age") !== null`
            );
            await h.setNativeValue("#student-age", "18");
            await h.clickByText("Save changes", "button[type=submit]");
            await h.waitFor(
                `/^\\/students\\/[a-f0-9]+$/.test(location.pathname) && document.body.textContent.includes("18 years")`
            );
            check("edit student updates the record and shows the detail page", true);
        });

        // 8. Delete with confirmation ---------------------------------------
        await step("delete with confirmation dialog", async () => {
            await h.evaluate(`document.querySelector('a[href="/students"]').click()`);
            await h.waitFor(`document.querySelectorAll("table.table tbody tr").length === 2`);
            await h.click('button[aria-label="Delete E2E Student Two"]');
            await h.waitFor(`document.querySelector(".modal") !== null`);
            check("delete opens a confirmation dialog", true);
            await h.click(".modal .btn--danger");
            await h.waitFor(
                `document.querySelectorAll("table.table tbody tr").length === 1 &&
                 !document.body.textContent.includes("E2E Student Two")`
            );
            check("confirming the dialog deletes the student", true);
        });

        // 9. Dashboard reflects real data -----------------------------------
        await step("dashboard reflects real data", async () => {
            await h.evaluate(`document.querySelector('a[href="/"]').click()`);
            await h.waitFor(`location.pathname === "/"`);
            await h.waitFor(
                `document.querySelectorAll(".stat-card__value")[0].textContent.trim() === "1"`
            );
            const barRows = await h.evaluate(`document.querySelectorAll(".bar-row__rect").length`);
            check(
                "dashboard totals and grade chart reflect the real data (1 student)",
                barRows >= 1,
                `bar rows: ${barRows}`
            );
        });

        // 10. Activity log ---------------------------------------------------
        await step("activity log records actions", async () => {
            await h.evaluate(`document.querySelector('a[href="/activity"]').click()`);
            await h.waitFor(`location.pathname === "/activity"`);
            // Wait for the Activity page itself: the dashboard also has an
            // .activity-feed preview, so scope to the page container.
            await h.waitFor(
                `(() => {
                    const page = document.querySelector(".page--narrow");
                    if (!page || !page.textContent.includes("Activity log")) return false;
                    const feed = page.querySelector(".activity-feed");
                    if (!feed) return false;
                    const text = feed.textContent || "";
                    return page.querySelectorAll(".activity-item:not(.activity-item--skeleton)").length >= 3 &&
                        text.includes("E2E Student One") && text.includes("E2E Student Two");
                })()`,
                10000
            );
            const activityText = await h.evaluate(
                `document.querySelector(".page--narrow .activity-feed").textContent`
            );
            check(
                "activity log records create/update/delete actions",
                activityText.includes("E2E Student One") && activityText.includes("E2E Student Two"),
                activityText.slice(0, 120)
            );
        });

        // 11. Profile update --------------------------------------------------
        await step("profile update", async () => {
            const menuExpanded = await h.evaluate(
                `document.querySelector('button[aria-label="Account menu"]')?.getAttribute("aria-expanded") === "true"`
            );
            if (!menuExpanded) await h.click('button[aria-label="Account menu"]');
            await h.waitFor(`document.querySelector(".user-menu") !== null`);
            await h.click(".user-menu a[href='/profile']");
            await h.waitFor(
                `location.pathname === "/profile" && document.querySelector("#profile-name") !== null`
            );
            await h.setNativeValue("#profile-name", "E2E Tester Renamed");
            await h.clickByText("Save changes", "button[type=submit]");
            await h.waitFor(`document.body.textContent.includes("E2E Tester Renamed")`);
            const chipName = await h.text(".user-chip__name");
            check(
                "profile update saves and refreshes the session user",
                chipName.includes("E2E Tester Renamed"),
                chipName
            );
        });

        // 11b. A wrong OTP code must not sign the user out -----------------
        await step("wrong verification code keeps the session", async () => {
            await h.waitFor(`location.pathname === "/profile" && document.body.textContent.includes("Email me a code")`);
            const sendClicked = await h.clickByText("Email me a code", "button");
            if (!sendClicked) throw new Error("Email me a code button was not found");
            await h.waitFor(`document.querySelector("#pw-code") !== null`);
            const bannerText = await h.evaluate(
                `document.querySelector(".auth-banner--warning")?.textContent || ""`
            );
            const devCode = (bannerText.match(/\d{6}/) || [])[0];
            if (!devCode) {
                throw new Error(
                    `dev OTP banner with the code was not found - run the e2e server without SMTP credentials: ${bannerText.slice(0, 120)}`
                );
            }
            check("dev OTP banner surfaces the code when SMTP is not configured", true);
            const wrongCode = devCode
                ? String((Number(devCode) + 1) % 1000000).padStart(6, "0")
                : "000000";
            await h.setNativeValue("#pw-code", wrongCode);
            await h.setNativeValue("#pw-new", "brand-new-password-123");
            await h.setNativeValue("#pw-confirm", "brand-new-password-123");
            await h.clickByText("Set new password", "button[type=submit]");
            await h.waitFor(`document.body.textContent.includes("Invalid or expired verification code")`);
            const sessionKept = await h.evaluate(
                `location.pathname === "/profile" &&
                 Boolean(localStorage.getItem("sm_token")) &&
                 Boolean(localStorage.getItem("sm_user"))`
            );
            check(
                "wrong verification code shows the error without signing out",
                sessionKept,
                `pathname/token state: ${sessionKept}`
            );
            // The correct code from the banner still works afterwards, and
            // the session that requested it stays signed in.
            await h.setNativeValue("#pw-code", devCode);
            await h.clickByText("Set new password", "button[type=submit]");
            await h.waitFor(
                `location.pathname === "/profile" &&
                 document.querySelector("#pw-code") === null &&
                 document.body.textContent.includes("Email me a code")`
            );
            check("correct verification code applies the new password and keeps the session", true);
        });

        // 12. Dark mode --------------------------------------------------------
        await step("dark mode", async () => {
            await h.click('button[aria-label="Switch to dark theme"]');
            await h.waitFor(`document.documentElement.getAttribute("data-theme") === "dark"`);
            const storedTheme = await h.evaluate(`localStorage.getItem("sm_theme")`);
            check("dark mode toggles and persists", storedTheme === "dark", String(storedTheme));
        });

        // 13. Theme + session survive a full reload ---------------------------
        await step("full reload keeps theme and session", async () => {
            await h.navigate(`${BASE}/students`);
            await h.waitFor(
                `location.pathname === "/students" && document.querySelectorAll("table.table tbody tr").length === 1`,
                20000
            );
            const stillDark = await h.evaluate(
                `document.documentElement.getAttribute("data-theme") === "dark"`
            );
            check("theme survives a full page reload", stillDark);
            check("session survives a full page reload (localStorage token)", true);
        });

        // 14. CSV export -------------------------------------------------------
        await step("CSV export downloads a file", async () => {
            const filesBefore = fs.readdirSync(downloadDir).length;
            const exportClicked = await h.clickByText("Export CSV", "button");
            if (!exportClicked) throw new Error("Export CSV button was not found");
            let downloaded = "";
            const dlDeadline = Date.now() + 20000;
            while (Date.now() < dlDeadline && !downloaded) {
                const files = fs
                    .readdirSync(downloadDir)
                    .filter((f) => !f.endsWith(".crdownload"));
                if (files.length > filesBefore) downloaded = files[files.length - 1];
                await sleep(200);
            }
            if (!downloaded) {
                const details = await h.evaluate(`({
                    toast: [...document.querySelectorAll(".toast")].map((item) => item.textContent).join(" | "),
                    exportRequests: performance.getEntriesByType("resource").filter((entry) => entry.name.includes("/students/export")).map((entry) => entry.name)
                })`);
                throw new Error(`no file appeared in the download directory: ${JSON.stringify(details)}`);
            }
            const csv = fs.readFileSync(path.join(downloadDir, downloaded), "utf8");
            check(
                "CSV export downloads a valid file",
                csv.includes("Name,Age,Grade") && csv.includes("E2E Student One"),
                downloaded
            );
        });

        // 15. Logout + auth guard --------------------------------------------
        await step("logout and auth guard", async () => {
            const tokenBeforeLogout = await h.evaluate(`localStorage.getItem("sm_token")`);
            await h.evaluate(`document.querySelector('button[aria-label="Account menu"]').click()`);
            await h.waitFor(`document.querySelector(".user-menu") !== null`);
            await h.clickByText("Log out", ".user-menu button");
            await h.waitFor(`location.pathname === "/login"`);
            check("logout returns to the login page", true);
            const cleared = await h.evaluate(
                `localStorage.getItem("sm_token") === null && localStorage.getItem("sm_user") === null`
            );
            const reused = await fetch(`${BASE}/auth/me`, {
                headers: { Authorization: `Bearer ${tokenBeforeLogout}` },
            });
            const reusedBody = await reused.json().catch(() => ({}));
            check(
                "logged-out token is revoked by the backend and local session is cleared",
                cleared && reused.status === 401 && reusedBody.code === "TOKEN_REVOKED",
                `cleared=${cleared} status=${reused.status} code=${reusedBody.code}`
            );

            await h.navigate(`${BASE}/students`);
            await h.waitFor(
                `location.pathname === "/login" && location.search.includes("login-required")`
            );
            check("unauthenticated access redirects to /login?reason=login-required", true);
        });

        // 15b. A regular member gets a read-only view of student records ----
        await step("member gets a read-only view of student records", async () => {
            const viewerEmail = `e2e-viewer-${Date.now()}@example.com`;
            await h.navigate(`${BASE}/login`);
            await h.waitFor(`document.querySelector(".auth-tabs") !== null`);
            await h.clickByText("Create account", '[role="tab"]');
            await h.waitFor(`document.querySelector("#auth-name") !== null`);
            await h.clickByText("Join institute", '[role="tab"]');
            await h.waitFor(`document.querySelector("#auth-institute-code") !== null`);
            await h.setNativeValue("#auth-institute-code", instituteCodeForE2e);
            await h.setNativeValue("#auth-name", "E2E Viewer");
            await h.setNativeValue("#auth-email", viewerEmail);
            await h.setNativeValue("#auth-password", "viewer-password-123");
            await sleep(800);
            await h.click(".auth-card .btn--block");
            await h.waitFor(
                `location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`,
                45000
            );
            check("fresh member registration lands on the view-only dashboard", true);
            const links = await h.evaluate(
                `[...document.querySelectorAll(".topbar__nav .topbar__link")].map((link) => link.textContent.trim())`
            );
            check(
                "member navigation exposes only Dashboard, Students, Reports and Profile",
                JSON.stringify(links) === JSON.stringify(["Dashboard", "Students", "Reports", "Profile"]),
                JSON.stringify(links)
            );
            await h.navigate(`${BASE}/profile`);
            await h.waitFor(`location.pathname === "/profile" && document.querySelector("#profile-name") !== null`);
            check(
                "member profile page contains no student records",
                await h.evaluate(
                    `document.body.textContent.includes("E2E Student One") === false &&
                     document.querySelector('input[aria-label="Search students"]') === null &&
                     document.querySelector('button[aria-label="Notifications"]') === null &&
                     document.querySelectorAll("table.table tbody tr").length === 0`
                )
            );
            await h.navigate(`${BASE}/students`);
            await h.waitFor(
                `location.pathname === "/students" && document.querySelectorAll("table.table tbody tr").length === 1`,
                20000
            );
            const memberDirectory = await h.evaluate(`({
                seesStudent: document.body.textContent.includes("E2E Student One"),
                hasAddButton: document.querySelector('a[href="/students/new"]') !== null,
                hasExport: [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Export CSV")),
                hasEdit: document.querySelector('button[aria-label^="Edit"]') !== null
            })`);
            check(
                "member sees the student directory without create, edit or export controls",
                memberDirectory.seesStudent &&
                    !memberDirectory.hasAddButton &&
                    !memberDirectory.hasExport &&
                    !memberDirectory.hasEdit,
                JSON.stringify(memberDirectory)
            );
            await h.click('button[aria-label="View E2E Student One"]');
            await h.waitFor(
                `location.pathname.startsWith("/students/") && document.querySelector(".student-profile-tabs") !== null`,
                20000
            );
            check("member can open a student's profile (view-only)", true);
            check(
                "member profile view hides the edit action",
                await h.evaluate(
                    `document.querySelector('a[href$="/edit"]') === null &&
                     [...document.querySelectorAll("button")].every((b) => !b.textContent.includes("Edit profile"))`
                )
            );
            await h.navigate(`${BASE}/reports`);
            await h.waitFor(`location.pathname === "/reports" && document.body.textContent.includes("View only")`);
            check(
                "member reports page is view-only (no CSV export button)",
                await h.evaluate(
                    `![...document.querySelectorAll("button")].some((b) => b.textContent.includes("Download CSV"))`
                )
            );
            await h.navigate(`${BASE}/students/000000000000000000000000`);
            await h.waitFor(
                `location.pathname === "/students/000000000000000000000000" &&
                 document.body.textContent.includes("Student not found")`
            );
            check("member opening a missing student sees the not-found state, not access denied", true);
            await h.navigate(`${BASE}/students/000000000000000000000000/edit`);
            await h.waitFor(`location.pathname === "/access-denied" && document.body.textContent.includes("Administrator access required")`);
            check("member cannot open an edit-student route", true);
            await h.navigate(`${BASE}/`);
            await h.waitFor(`location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`, 45000);
            check("member visiting the root dashboard sees the view-only dashboard", true);

            const memberToken = await h.evaluate(`localStorage.getItem("sm_token")`);
            await h.click('button[aria-label="Account menu"]');
            await h.waitFor(`document.querySelector(".user-menu") !== null`);
            await h.clickByText("Log out everywhere", ".user-menu button");
            await h.waitFor(`location.pathname === "/login" && document.querySelector("#auth-email") !== null`);
            const reusedMember = await fetch(`${BASE}/auth/me`, {
                headers: { Authorization: `Bearer ${memberToken}` },
            });
            const reusedMemberBody = await reusedMember.json().catch(() => ({}));
            check(
                "member logout-everywhere revokes the session token",
                reusedMember.status === 401 && reusedMemberBody.code === "TOKEN_REVOKED",
                `status=${reusedMember.status} code=${reusedMemberBody.code}`
            );
        });

        // 16. OAuth one-use ticket failure handling --------------------------
        await step("expired OAuth ticket is cleared and reported safely", async () => {
            await h.navigate(`${BASE}/login#oauth_ticket=expired-test-ticket`);
            await h.waitFor(`document.querySelector(".auth-banner--error") !== null`);
            const message = await h.text(".auth-banner--error");
            const hash = await h.evaluate(`location.hash`);
            check(
                "expired OAuth ticket shows a recoverable error without remaining in the URL",
                /expired/i.test(message) && hash === "",
                `${message} | hash: ${hash}`
            );
        });

        // 17. Login again ------------------------------------------------------
        await step("login again", async () => {
            await h.waitFor(`document.querySelector("#auth-email") !== null`);
            await h.setNativeValue("#auth-email", email);
            // The password was replaced through the OTP flow in step 11b.
            await h.setNativeValue("#auth-password", "brand-new-password-123");
            await h.click(".auth-card .btn--block");
            await h.waitFor(`location.pathname === "/"`);
            check("logging in again with the password set through the OTP flow works", true);
        });

        // 17. SPA fallback for unknown client routes ---------------------------
        await step("SPA fallback 404 page", async () => {
            await h.navigate(`${BASE}/definitely-not-a-page`);
            await h.waitFor(`document.body.textContent.includes("Page not found")`, 10000);
            check("unknown routes render the React 404 page (SPA fallback)", true);
        });

        // 18. Console/page errors ----------------------------------------------
        check(
            "no JavaScript console errors during the whole run",
            pageErrors.length === 0,
            pageErrors.slice(0, 5).join(" | ")
        );
    } finally {
        try {
            if (ws) ws.close();
        } catch {
            // ignore
        }
        chrome.kill();
        await sleep(300);
        try {
            fs.rmSync(profileDir, { recursive: true, force: true });
        } catch {
            // ignore
        }
    }

    console.log(`\n${passed} passed, ${failures.length} failed`);

    if (failures.length > 0) {
        console.log(`\nFailed checks:\n${failures.map((name) => `  - ${name}`).join("\n")}`);
        process.exitCode = 1;
    }
}

run().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
