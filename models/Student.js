const mongoose = require("mongoose");
const { ENROLLMENT_STATUSES } = require("../constants/student");

const personalInfoSchema = new mongoose.Schema(
    {
        profilePhotoUrl: { type: String, trim: true, maxlength: 2048 },
        dateOfBirth: {
            type: Date,
            validate: {
                validator: (value) => !value || value <= new Date(),
                message: "Date of birth cannot be in the future.",
            },
        },
        gender: { type: String, trim: true, maxlength: 40 },
        bloodGroup: { type: String, trim: true, maxlength: 12 },
        email: { type: String, trim: true, lowercase: true, maxlength: 254 },
        phone: { type: String, trim: true, maxlength: 25 },
        address: { type: String, trim: true, maxlength: 240 },
        city: { type: String, trim: true, maxlength: 100 },
        state: { type: String, trim: true, maxlength: 100 },
        postalCode: { type: String, trim: true, maxlength: 24 },
    },
    { _id: false }
);

const guardianInfoSchema = new mongoose.Schema(
    {
        name: { type: String, trim: true, minlength: 2, maxlength: 80 },
        relationship: { type: String, trim: true, maxlength: 50 },
        phone: { type: String, trim: true, maxlength: 25 },
        email: { type: String, trim: true, lowercase: true, maxlength: 254 },
        occupation: { type: String, trim: true, maxlength: 100 },
    },
    { _id: false }
);

const admissionInfoSchema = new mongoose.Schema(
    {
        studentId: { type: String, trim: true, minlength: 3, maxlength: 48 },
        rollNumber: { type: String, trim: true, maxlength: 48 },
        registrationNumber: { type: String, trim: true, maxlength: 64 },
        admissionDate: { type: Date },
        admissionType: { type: String, trim: true, maxlength: 60 },
        enrollmentStatus: { type: String, enum: ENROLLMENT_STATUSES },
    },
    { _id: false }
);

const academicInfoSchema = new mongoose.Schema(
    {
        // These labels remain free text in Phase 1. Phase 2 will migrate them
        // to Department/Course references without constraining institution structures.
        department: { type: String, trim: true, maxlength: 120 },
        degree: { type: String, trim: true, maxlength: 120 },
        course: { type: String, trim: true, maxlength: 120 },
        specialization: { type: String, trim: true, maxlength: 120 },
        admissionBatch: { type: String, trim: true, maxlength: 40 },
        academicYear: { type: String, trim: true, maxlength: 40 },
        yearOfStudy: {
            type: Number,
            min: 1,
            max: 12,
            validate: {
                validator: (value) => value === undefined || Number.isInteger(value),
                message: "Year of study must be a whole number.",
            },
        },
        currentSemester: { type: String, trim: true, maxlength: 60 },
        section: { type: String, trim: true, maxlength: 40 },
        advisor: { type: String, trim: true, maxlength: 120 },
    },
    { _id: false }
);

const studentSchema = new mongoose.Schema(
    {
        // Preserve the original required fields and their API contract.
        name: {
            type: String,
            required: [true, "Name is required"],
            trim: true,
            minlength: [2, "Name must be at least 2 characters"],
            maxlength: [80, "Name must be at most 80 characters"],
        },
        age: {
            type: Number,
            required: [true, "Age is required"],
            min: [1, "Age must be at least 1"],
            max: [120, "Age must be at most 120"],
            validate: {
                validator: Number.isInteger,
                message: "Age must be a whole number",
            },
        },
        grade: {
            type: String,
            required: [true, "Grade is required"],
            trim: true,
            minlength: [1, "Grade cannot be empty"],
            maxlength: [30, "Grade must be at most 30 characters"],
        },

        // Owning institute (tenant). Set from the creating admin's account;
        // clients can never choose it in a request body.
        instituteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Institute",
            index: true,
            default: null,
        },

        // Optional blocks keep all existing student documents valid and keep
        // unrelated academic history out of this core student record.
        personalInfo: { type: personalInfoSchema, default: undefined },
        guardianInfo: { type: guardianInfoSchema, default: undefined },
        admissionInfo: { type: admissionInfoSchema, default: undefined },
        academicInfo: { type: academicInfoSchema, default: undefined },
    },
    { timestamps: true }
);

// Indexes used by current list/dashboard APIs and the new student identifier.
studentSchema.index({ name: 1 });
studentSchema.index({ grade: 1 });
studentSchema.index({ createdAt: -1 });
// Student IDs are unique per institute, not globally: two institutes may
// both have a STU-2026-00001.
studentSchema.index(
    { instituteId: 1, "admissionInfo.studentId": 1 },
    { unique: true, sparse: true, name: "student_institute_admission_id_unique" }
);
studentSchema.index({ instituteId: 1, createdAt: -1 });
studentSchema.index({ "admissionInfo.rollNumber": 1 });
studentSchema.index({ "academicInfo.department": 1, "academicInfo.course": 1 });

module.exports = mongoose.model("Student", studentSchema);
