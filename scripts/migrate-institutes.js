#!/usr/bin/env node
"use strict";

/*
 * Backfill multi-tenancy: create a "Default Institute" owned by OWNER_EMAIL
 * (default shoaibali8320@gmail.com) and assign every legacy user, student,
 * and activity document that has no instituteId yet to it. Also syncs the
 * Student indexes (drops the legacy globally-unique studentId index and
 * creates the per-institute compound unique index).
 *
 *   npm run migrate:institutes              dry run: report counts only
 *   npm run migrate:institutes -- --apply   create institute + backfill
 *
 * Idempotent: documents that already have an instituteId are never touched,
 * and re-running reuses the existing Default Institute.
 */

require("dotenv").config();

const crypto = require("node:crypto");
const mongoose = require("mongoose");
const config = require("../config");
const Institute = require("../models/Institute");
const Student = require("../models/Student");

const apply = process.argv.includes("--apply");
const OWNER_EMAIL = (process.env.OWNER_EMAIL || "shoaibali8320@gmail.com").toLowerCase();
const DEFAULT_INSTITUTE_NAME = "Default Institute";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const missingInstituteId = {
    $or: [{ instituteId: { $exists: false } }, { instituteId: null }],
};

function generateCode() {
    return Array.from({ length: 8 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join("");
}

async function createInstituteWithRetry(ownerId) {
    let lastErr = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
            return await Institute.create({
                name: DEFAULT_INSTITUTE_NAME,
                code: generateCode(),
                createdBy: ownerId,
            });
        } catch (err) {
            if (!err || err.code !== 11000) throw err;
            lastErr = err;
        }
    }
    throw lastErr || new Error("Could not allocate an institute code.");
}

async function run() {
    await mongoose.connect(config.mongoUri);
    try {
        const db = mongoose.connection.db;
        const users = db.collection("users");
        const students = db.collection("students");
        const activities = db.collection("activities");
        const institutes = db.collection("institutes");

        const owner = await users.findOne({ email: OWNER_EMAIL }, { projection: { _id: 1, name: 1 } });
        const existing = owner
            ? await institutes.findOne({ name: DEFAULT_INSTITUTE_NAME, createdBy: owner._id })
            : await institutes.findOne({ name: DEFAULT_INSTITUTE_NAME });

        const counts = {
            users: await users.countDocuments(missingInstituteId),
            students: await students.countDocuments(missingInstituteId),
            activities: await activities.countDocuments(missingInstituteId),
        };

        console.log(`Database: ${mongoose.connection.name}`);
        console.log(`Owner account: ${OWNER_EMAIL} ${owner ? "(found)" : "(NOT FOUND)"}`);
        console.log(
            `Default Institute: ${existing ? `already exists (${existing._id}, code ${existing.code})` : "not created yet"}`
        );
        console.log(
            `Missing instituteId — users: ${counts.users}, students: ${counts.students}, activities: ${counts.activities}`
        );

        if (!apply) {
            console.log("Dry run only. Re-run with --apply to backfill.");
            return;
        }

        if (!owner) {
            throw new Error(`Owner account ${OWNER_EMAIL} not found; refusing to guess Default Institute ownership.`);
        }

        const institute = existing || (await createInstituteWithRetry(owner._id));
        console.log(`Institute: ${institute.name} (${institute._id}) code ${institute.code}`);

        const userResult = await users.updateMany(missingInstituteId, { $set: { instituteId: institute._id } });
        const studentResult = await students.updateMany(missingInstituteId, {
            $set: { instituteId: institute._id },
        });
        const activityResult = await activities.updateMany(missingInstituteId, {
            $set: { instituteId: institute._id },
        });
        console.log(
            `Assigned — users: ${userResult.modifiedCount}, students: ${studentResult.modifiedCount}, activities: ${activityResult.modifiedCount}`
        );

        // Drops indexes that are no longer in the schema (the legacy global
        // studentId unique index) and creates the per-institute compound one.
        const dropped = await Student.syncIndexes();
        console.log(`Student indexes synced (dropped: ${Object.keys(dropped).join(", ") || "none"}).`);

        const remaining = {
            users: await users.countDocuments(missingInstituteId),
            students: await students.countDocuments(missingInstituteId),
            activities: await activities.countDocuments(missingInstituteId),
        };
        console.log(`Remaining without instituteId — users: ${remaining.users}, students: ${remaining.students}, activities: ${remaining.activities}`);
    } finally {
        await mongoose.disconnect();
    }
}

run().catch((err) => {
    console.error(`Institute migration failed: ${err.message}`);
    process.exitCode = 1;
});
