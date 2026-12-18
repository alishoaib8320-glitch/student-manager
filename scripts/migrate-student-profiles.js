#!/usr/bin/env node
"use strict";

const mongoose = require("mongoose");
const config = require("../config");
const Student = require("../models/Student");

const apply = process.argv.includes("--apply");
const studentIdPath = "admissionInfo.studentId";
const missingStudentId = {
    $or: [
        { [studentIdPath]: { $exists: false } },
        { [studentIdPath]: null },
        { [studentIdPath]: "" },
        { [studentIdPath]: { $regex: /^\s*$/ } },
    ],
};

async function run() {
    await mongoose.connect(config.mongoUri);
    try {
        const collection = Student.collection;
        const databaseName = mongoose.connection.name;
        const count = await collection.countDocuments(missingStudentId);

        console.log(`Database: ${databaseName}`);
        console.log(`Students missing an ID: ${count}`);

        if (!apply) {
            console.log("Dry run only. No documents changed.");
            console.log("Review this database, then rerun with --apply to backfill IDs.");
            return;
        }

        const cursor = collection.find(missingStudentId, {
            projection: { _id: 1, createdAt: 1 },
        });
        let updated = 0;

        for await (const student of cursor) {
            const year = student.createdAt && !Number.isNaN(new Date(student.createdAt).getTime())
                ? new Date(student.createdAt).getUTCFullYear()
                : "LEGACY";
            const studentId = `STU-${year}-${student._id.toString().toUpperCase()}`;

            const result = await collection.updateOne(
                { _id: student._id, ...missingStudentId },
                { $set: { [studentIdPath]: studentId } }
            );
            updated += result.modifiedCount;
        }

        console.log(`Backfilled ${updated} student IDs. Existing profile fields and timestamps were not modified.`);
    } finally {
        await mongoose.disconnect();
    }
}

run().catch((err) => {
    console.error(`Student profile migration failed: ${err.message}`);
    process.exitCode = 1;
});
