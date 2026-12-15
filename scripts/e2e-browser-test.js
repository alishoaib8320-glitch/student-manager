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

async function resetE2eDatabase() {
    const mongoose = require("mongoose");
    await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    console.log(`Fresh e2e database: ${MONGO_URI}\n`);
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
                if (!url.includes("favicon") && !entryText.includes("favicon")) {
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

        const email = `e2e-${Date.now()}@example.com`;
        const password = "e2e-password-123";

        // 1. Login page renders -------------------------------------------
        await step("login page renders", async () => {
            await h.waitFor(`document.querySelector("#auth-email") !== null`);
            check("login page renders", true);
        });

        // 2. Register a new account ---------------------------------------
        await step("register creates a session and lands on the dashboard", async () => {
            await h.clickByText("Create account", '[role="tab"]');
            await h.waitFor(`document.querySelector("#auth-name") !== null`);
            await h.setNativeValue("#auth-name", "E2E Tester");
            await h.setNativeValue("#auth-email", email);
            await h.setNativeValue("#auth-password", password);
            await h.click(".auth-card .btn--block");
            await h.waitFor(
                `location.pathname === "/" && document.querySelectorAll(".stat-card__value").length === 4`
            );
            check("register creates a session and lands on the dashboard", true);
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
        });

        await step("sidebar nav", async () => {
            const navCount = await h.evaluate(
                `document.querySelectorAll("a.sidebar__link").length`
            );
            check("sidebar renders four nav links for a normal user", navCount === 4, `got ${navCount}`);
        });

        // 3. Create two students via the UI --------------------------------
        const createStudent = async (name, age, grade) => {
            await h.evaluate(`document.querySelector('a[href="/students"]').click()`);
            await h.waitFor(`location.pathname === "/students"`);
            await h.waitFor(`document.querySelector('a[href="/students/new"]') !== null`);
            await h.evaluate(`document.querySelector('a[href="/students/new"]').click()`);
            await h.waitFor(`document.querySelector("#student-name") !== null`);
            await h.setNativeValue("#student-name", name);
            await h.setNativeValue("#student-age", age);
            await h.setNativeValue("#student-grade", grade);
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
            await createStudent("E2E Student Two", "17", "11");
            check("create student (E2E Student Two) through the form", true);
        });

        // 4. Table structure ------------------------------------------------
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
            await h.setNativeValue('input[aria-label="Search students by name"]', "Two");
            await h.waitFor(
                `document.querySelectorAll("table.table tbody tr").length === 1 &&
                 document.body.textContent.includes("E2E Student Two")`,
                8000
            );
            check("search narrows the table to one matching student", true);

            await h.setNativeValue('input[aria-label="Search students by name"]', "");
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
            await h.waitFor(
                `document.querySelectorAll(".activity-item:not(.activity-item--skeleton)").length >= 3`
            );
            const activityText = await h.evaluate(
                `document.querySelector(".activity-feed").textContent`
            );
            check(
                "activity log records create/update/delete actions",
                activityText.includes("E2E Student One") && activityText.includes("E2E Student Two"),
                activityText.slice(0, 120)
            );
        });

        // 11. Profile update --------------------------------------------------
        await step("profile update", async () => {
            await h.evaluate(`document.querySelector('button[aria-label="Account menu"]').click()`);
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
            await h.clickByText("Export CSV", "button");
            let downloaded = "";
            const dlDeadline = Date.now() + 8000;
            while (Date.now() < dlDeadline && !downloaded) {
                const files = fs
                    .readdirSync(downloadDir)
                    .filter((f) => !f.endsWith(".crdownload"));
                if (files.length > filesBefore) downloaded = files[files.length - 1];
                await sleep(200);
            }
            if (!downloaded) throw new Error("no file appeared in the download directory");
            const csv = fs.readFileSync(path.join(downloadDir, downloaded), "utf8");
            check(
                "CSV export downloads a valid file",
                csv.includes("Name,Age,Grade") && csv.includes("E2E Student One"),
                downloaded
            );
        });

        // 15. Logout + auth guard --------------------------------------------
        await step("logout and auth guard", async () => {
            await h.evaluate(`document.querySelector('button[aria-label="Account menu"]').click()`);
            await h.waitFor(`document.querySelector(".user-menu") !== null`);
            await h.clickByText("Log out", ".user-menu button");
            await h.waitFor(`location.pathname === "/login"`);
            check("logout returns to the login page", true);

            await h.navigate(`${BASE}/students`);
            await h.waitFor(
                `location.pathname === "/login" && location.search.includes("login-required")`
            );
            check("unauthenticated access redirects to /login?reason=login-required", true);
        });

        // 16. Login again ------------------------------------------------------
        await step("login again", async () => {
            await h.waitFor(`document.querySelector("#auth-email") !== null`);
            await h.setNativeValue("#auth-email", email);
            await h.setNativeValue("#auth-password", password);
            await h.click(".auth-card .btn--block");
            await h.waitFor(`location.pathname === "/"`);
            check("logging in again with the same credentials works", true);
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
