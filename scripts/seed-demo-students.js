#!/usr/bin/env node
"use strict";

/*
 * Seed a deterministic set of demo students for a fresh deployment.
 *
 *   npm run seed:demo                dry run: show what would be inserted
 *   npm run seed:demo -- --apply     insert the demo students
 *   npm run seed:demo -- --clear --apply
 *                                    remove exactly the records this script
 *                                    created (studentId STU-<year>-<5 digits>)
 *
 * The script targets the database in MONGO_URI (.env / environment). Data is
 * generated from a fixed seed, so every run produces the same 500 records.
 * Real records are never touched: inserts refuse to run when the students
 * collection already has documents unless --force is given, and --clear only
 * matches the demo studentId pattern (the app's own IDs use 10 hex chars and
 * the legacy backfill uses a 24-char Mongo id).
 */

require("dotenv").config();

const mongoose = require("mongoose");
const config = require("../config");
const Student = require("../models/Student");

const DEMO_COUNT = 500;
const DEMO_ID_PATTERN = /^STU-\d{4}-\d{5}$/;
// Demo students belong to this account's institute (multi-tenancy). Run
// `npm run migrate:institutes -- --apply` first on a pre-tenancy database.
// OWNER_EMAIL must be set explicitly; no default to avoid seeding into the
// wrong account.
const OWNER_EMAIL = process.env.OWNER_EMAIL ? process.env.OWNER_EMAIL.toLowerCase() : null;

const apply = process.argv.includes("--apply");
const force = process.argv.includes("--force");
const clear = process.argv.includes("--clear");

// --- deterministic randomness -------------------------------------------
function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const rand = mulberry32(20261223);
const pick = (items) => items[Math.floor(rand() * items.length)];
const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
const weighted = (pairs) => {
    const total = pairs.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = rand() * total;
    for (const [value, weight] of pairs) {
        roll -= weight;
        if (roll <= 0) return value;
    }
    return pairs[pairs.length - 1][0];
};

// --- data pools -----------------------------------------------------------
const FIRST_NAMES = [
    "Aarav", "Priya", "James", "Maria", "Wei", "Fatima", "Luca", "Sophia",
    "Noah", "Amara", "Diego", "Yuki", "Omar", "Elena", "Ravi", "Chloe",
    "Ivan", "Zara", "Mateo", "Nina", "Kwame", "Ingrid", "Hassan", "Leila",
    "Tomasz", "Ana", "Felix", "Aisha", "Pedro", "Mei", "Jonas", "Rosa",
    "Karim", "Anna", "Dmitri", "Sara", "Hugo", "Maya", "Ethan", "Isla",
    "Rohan", "Camila", "Kenji", "Nadia", "Paul", "Simone", "Vikram", "Tara",
];

const LAST_NAMES = [
    "Sharma", "Khan", "Garcia", "Chen", "Rossi", "Silva", "Novak", "Haddad",
    "Okafor", "Larsen", "Patel", "Mueller", "Santos", "Kim", "Ali", "Brown",
    "Ivanov", "Fischer", "Nguyen", "Costa", "Ahmed", "Weber", "Lopez", "Park",
    "Singh", "Taylor", "Volkov", "Schulz", "Ramos", "Sato", "Mensah", "Berg",
    "Rahman", "Dubois", "Olsen", "Reyes", "Bose", "Kaur", "Meyer", "Holt",
];

const RELATIONSHIPS = ["Father", "Mother", "Guardian"];
const OCCUPATIONS = [
    "Engineer", "Teacher", "Nurse", "Accountant", "Manager", "Designer",
    "Business Owner", "Government Service", "Researcher", "Technician",
];
const CITIES = [
    ["Springfield", "Illinois"], ["Madison", "Wisconsin"],
    ["Riverside", "California"], ["Georgetown", "Texas"],
    ["Arlington", "Virginia"], ["Cleveland", "Ohio"],
    ["Portland", "Oregon"], ["Austin", "Texas"],
    ["Boston", "Massachusetts"], ["Seattle", "Washington"],
];
const PROGRAMS = [
    { department: "Computer Science", course: "B.Tech Computer Science", degree: "B.Tech" },
    { department: "Computer Science", course: "B.Sc Information Technology", degree: "B.Sc" },
    { department: "Electrical Engineering", course: "B.Tech Electrical Engineering", degree: "B.Tech" },
    { department: "Mechanical Engineering", course: "B.Tech Mechanical Engineering", degree: "B.Tech" },
    { department: "Business Administration", course: "BBA Business Administration", degree: "BBA" },
    { department: "Design", course: "B.Des Product Design", degree: "B.Des" },
    { department: "Design", course: "B.Des Visual Communication", degree: "B.Des" },
    { department: "Sciences", course: "B.Sc Physics", degree: "B.Sc" },
    { department: "Sciences", course: "B.Sc Mathematics", degree: "B.Sc" },
    { department: "Arts and Humanities", course: "B.A Psychology", degree: "B.A" },
    { department: "Arts and Humanities", course: "B.A English Literature", degree: "B.A" },
    { department: "Health Sciences", course: "B.Sc Biotechnology", degree: "B.Sc" },
];
const ADVISORS = [
    "Dr. Alvarez", "Dr. Barrett", "Dr. Chandra", "Dr. Dubois", "Dr. Eriksen",
    "Dr. Fontaine", "Dr. Gupta", "Dr. Hollis", "Dr. Iqbal", "Dr. Jensen",
];
const GRADES = ["9", "10", "11", "12"];
const GRADE_AGE = { "9": 14, "10": 15, "11": 16, "12": 17 };
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

// --- record builder -------------------------------------------------------
async function buildStudents(count) {
    const now = new Date();
    const currentYear = now.getFullYear();
    // Academic year spanning the current calendar date (Jul-Jun).
    const academicStart = now.getMonth() >= 6 ? currentYear : currentYear - 1;
    const academicYear = `${academicStart}-${String(academicStart + 1).slice(2)}`;

    // Unique full names: every first/last pair once, shuffled, then taken.
    const pairs = [];
    for (const first of FIRST_NAMES) {
        for (const last of LAST_NAMES) pairs.push([first, last]);
    }
    for (let i = pairs.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
    }

    const records = [];
    for (let i = 0; i < count; i += 1) {
        const [first, last] = pairs[i];
        const grade = pick(GRADES);
        const age = GRADE_AGE[grade] + randInt(0, 1);
        const birthMonth = randInt(0, 11);
        const birthDay = randInt(1, 28);
        const dateOfBirth = new Date(currentYear - age, birthMonth, birthDay);

        // Enrollments spread across the last ~700 days so the monthly chart
        // and "recent students" lists show real distribution.
        const createdAt = new Date(
            now.getTime() - randInt(0, 700) * 24 * 60 * 60 * 1000 - randInt(0, 86399) * 1000
        );
        const admissionDate = new Date(
            Math.min(createdAt.getTime() + randInt(0, 10) * 24 * 60 * 60 * 1000, now.getTime() - 86400000)
        );
        const admissionYear = admissionDate.getFullYear();
        const seq = String(i + 1).padStart(5, "0");
        const program = pick(PROGRAMS);
        const guardianFirst = pick(FIRST_NAMES);
        const [city, state] = pick(CITIES);
        const yearOfStudy = Math.min(4, Math.max(1, currentYear - admissionYear + 1));

        const record = {
            name: `${first} ${last}`,
            age,
            grade,
            personalInfo: {
                dateOfBirth,
                gender: pick(["Male", "Female", "Non-binary"]),
                bloodGroup: pick(BLOOD_GROUPS),
                email: `${first}.${last}${i + 1}@example.edu`.toLowerCase(),
                phone: `+1 555 010 ${1000 + i}`,
                address: `${100 + i} ${pick(["Maple", "Oak", "Cedar", "Pine", "Elm", "Lake", "Hill", "Park"])} Street`,
                city,
                state,
                postalCode: String(10000 + i),
            },
            guardianInfo: {
                name: `${guardianFirst} ${last}`,
                relationship: pick(RELATIONSHIPS),
                phone: `+1 555 020 ${1000 + i}`,
                email: `${guardianFirst}.${last}${i + 1}@example.com`.toLowerCase(),
                occupation: pick(OCCUPATIONS),
            },
            admissionInfo: {
                studentId: `STU-${admissionYear}-${seq}`,
                rollNumber: `R${seq}`,
                registrationNumber: `REG-${admissionYear}-${seq}`,
                admissionDate,
                admissionType: weighted([["Regular", 85], ["Transfer", 15]]),
                enrollmentStatus: weighted([
                    ["active", 82],
                    ["graduated", 6],
                    ["on_leave", 4],
                    ["withdrawn", 3],
                    ["suspended", 3],
                    ["transferred", 2],
                ]),
            },
            academicInfo: {
                department: program.department,
                course: program.course,
                degree: program.degree,
                admissionBatch: `${admissionYear}-${String(admissionYear + 1).slice(2)}`,
                academicYear,
                yearOfStudy,
                currentSemester: pick(["Semester 1", "Semester 2"]),
                section: pick(["A", "B", "C"]),
                advisor: pick(ADVISORS),
            },
            createdAt,
            updatedAt: createdAt,
        };

        const doc = new Student(record);
        try {
            await doc.validate();
        } catch (err) {
            throw new Error(`Generated record ${i + 1} failed validation: ${err.message}`);
        }
        records.push(doc.toObject({ getters: false, virtuals: false }));
    }

    return records;
}

// --- main -----------------------------------------------------------------
async function run() {
    if (!OWNER_EMAIL) {
        throw new Error(
            "OWNER_EMAIL environment variable is required. " +
                "Set it to your account email before running the demo seeder."
        );
    }

    await mongoose.connect(config.mongoUri);
    try {
        const collection = Student.collection;
        const databaseName = mongoose.connection.name;
        const existing = await collection.countDocuments();
        const demoExisting = await collection.countDocuments({
            "admissionInfo.studentId": { $regex: DEMO_ID_PATTERN },
        });

        console.log(`Database: ${databaseName}`);
        console.log(`Existing students: ${existing} (demo pattern: ${demoExisting})`);

        if (clear) {
            console.log(`Demo students matching ${DEMO_ID_PATTERN}: ${demoExisting}`);
            if (!apply) {
                console.log("Dry run only. Re-run with --clear --apply to remove them.");
                return;
            }
            const result = await collection.deleteMany({
                "admissionInfo.studentId": { $regex: DEMO_ID_PATTERN },
            });
            console.log(`Removed ${result.deletedCount} demo students. Real records were not touched.`);
            return;
        }

        if (existing > 0 && !force) {
            console.log(
                "The students collection already has documents, so nothing was inserted.\n" +
                "Use --force to add the demo set alongside existing records, or\n" +
                "--clear --apply to remove a previously seeded demo set first."
            );
            return;
        }

        const owner = await mongoose.connection.db
            .collection("users")
            .findOne({ email: OWNER_EMAIL }, { projection: { instituteId: 1 } });
        if (!owner || !owner.instituteId) {
            console.log(
                `No institute found for ${OWNER_EMAIL}. Run \`npm run migrate:institutes -- --apply\` first, then seed again.`
            );
            return;
        }

        const records = await buildStudents(DEMO_COUNT);
        for (const record of records) {
            record.instituteId = owner.instituteId;
        }
        console.log(`Demo students ready: ${records.length}`);
        console.log(`Sample: ${JSON.stringify(records[0], null, 2)}`);

        if (!apply) {
            console.log("Dry run only. Re-run with --apply to insert.");
            return;
        }

        const result = await collection.insertMany(records, { ordered: true });
        const total = await collection.countDocuments();
        console.log(`Inserted ${result.insertedCount} demo students. Collection total: ${total}.`);
    } finally {
        await mongoose.disconnect();
    }
}

run().catch((err) => {
    console.error(`Demo seed failed: ${err.message}`);
    process.exitCode = 1;
});
