#!/usr/bin/env node
/*
 * Starts the API server and the Vite dev server together so the whole app
 * can be run with one command:  npm run dev:all
 *
 * No extra dependency (no concurrently/nodemon) - just two child processes
 * with prefixed output. Ctrl+C stops both.
 */
"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CLIENT = path.join(ROOT, "client");
const USE_SHELL = process.platform === "win32";

const children = [];

function start(name, command, args, cwd) {
    const child = spawn(command, args, {
        cwd,
        env: process.env,
        shell: USE_SHELL,
        windowsHide: true,
    });

    const prefix = `[${name}] `;

    const forward = (stream, target) => {
        let buffer = "";
        stream.on("data", (chunk) => {
            buffer += chunk.toString();
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop();
            for (const line of lines) {
                if (line.trim()) {
                    target.write(prefix + line + "\n");
                }
            }
        });
    };

    if (child.stdout) {
        forward(child.stdout, process.stdout);
    }
    if (child.stderr) {
        forward(child.stderr, process.stderr);
    }

    child.on("exit", (code, signal) => {
        if (!shuttingDown) {
            console.log(`${prefix}exited (${signal || code}) - stopping the other process.`);
            shutdown(typeof code === "number" ? code : 1);
        }
    });

    children.push(child);
    return child;
}

let shuttingDown = false;

function shutdown(code) {
    if (shuttingDown) {
        return;
    }
    shuttingDown = true;

    for (const child of children) {
        if (!child.killed) {
            try {
                child.kill();
            } catch (err) {
                // process already gone
            }
        }
    }

    process.exit(code);
}

console.log("Starting API (server.js) and Vite dev server (client/)...\n");

start("api", process.execPath, ["--watch", "server.js"], ROOT);
start("web", "npm", ["run", "dev"], CLIENT);

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
