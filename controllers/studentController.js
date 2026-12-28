const crypto = require("node:crypto");
const Student = require("../models/Student");
const activity = require("../services/activity");
const { studentsToCsv } = require("../utils/csv");
const {
    validateStudent,
    isValidObjectId,
    escapeRegex,
} = require("../utils/validation");

const SORTABLE_FIELDS = {
    name: "name",
    age: "age",
    createdAt: "createdAt",
};

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

function invalidId(res) {
    return res.status(400).json({ message: "Invalid student id." });
}

function notFound(res) {
    return res.status(404).json({ message: "Student not found." });
}

function validationError(res, errors) {
    return res.status(400).json({
        message: "Please fix the highlighted fields.",
        errors,
    });
}

function duplicateStudentId(res) {
    return res.status(409).json({
        message: "That student ID is already in use.",
        code: "DUPLICATE_STUDENT_ID",
        errors: [{ field: "admissionInfo.studentId", message: "Choose a unique student ID." }],
    });
}

function isDuplicateStudentId(err) {
    return Boolean(
        err && err.code === 11000 &&
        (!err.keyPattern || err.keyPattern["admissionInfo.studentId"])
    );
}

// Every student query is scoped to the signed-in user's institute, so one
// institute's records are invisible (404/empty) to every other institute.
function instituteScope(req) {
    return { instituteId: req.user && req.user.instituteId ? req.user.instituteId : null };
}

/**
 * Shared parsing for the list and CSV-export endpoints: search, grade
 * filter, sorting and pagination are validated and clamped here so both
 * endpoints behave identically.
 */
function parseListQuery(query = {}) {
    const search =
        typeof query.search === "string" ? query.search.trim().slice(0, 80) : "";
    const grade =
        typeof query.grade === "string" ? query.grade.trim().slice(0, 30) : "";

    const sortBy = SORTABLE_FIELDS[query.sortBy] || "createdAt";
    const order = query.order === "asc" ? 1 : -1;

    const rawPage = Number.parseInt(query.page, 10);
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

    const rawLimit = Number.parseInt(query.limit, 10);
    const limit = Number.isInteger(rawLimit)
        ? Math.min(MAX_LIMIT, Math.max(1, rawLimit))
        : DEFAULT_LIMIT;

    const filter = {};
    if (search) {
        const pattern = { $regex: escapeRegex(search), $options: "i" };
        filter.$or = [
            { name: pattern },
            { "admissionInfo.studentId": pattern },
            { "admissionInfo.rollNumber": pattern },
            { "admissionInfo.registrationNumber": pattern },
            { "personalInfo.email": pattern },
        ];
    }
    if (grade) {
        filter.grade = grade;
    }

    return { search, grade, sortBy, order, page, limit, filter };
}

// LIST (search / filter / sort / paginate) ------------------------------
async function listStudents(req, res, next) {
    try {
        const { filter, sortBy, order, page, limit } = parseListQuery(req.query);
        const scopedFilter = { ...filter, ...instituteScope(req) };

        const [total, students] = await Promise.all([
            Student.countDocuments(scopedFilter),
            Student.find(scopedFilter)
                .sort({ [sortBy]: order })
                .collation({ locale: "en", strength: 2 })
                .skip((page - 1) * limit)
                .limit(limit),
        ]);

        return res.status(200).json({
            students,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    } catch (err) {
        return next(err);
    }
}

// DISTINCT GRADES (filter dropdown) -------------------------------------
async function listGrades(req, res, next) {
    try {
        const grades = await Student.distinct("grade", instituteScope(req));
        grades.sort((a, b) =>
            a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
        );

        return res.status(200).json({ grades });
    } catch (err) {
        return next(err);
    }
}

// CSV EXPORT ------------------------------------------------------------
async function exportStudents(req, res, next) {
    try {
        const { filter } = parseListQuery(req.query);

        const students = await Student.find({ ...filter, ...instituteScope(req) })
            .sort({ name: 1 })
            .collation({ locale: "en", strength: 2 })
            .lean();

        const csv = studentsToCsv(students);
        const stamp = new Date().toISOString().slice(0, 10);

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="students-${stamp}.csv"`);
        res.setHeader("Cache-Control", "no-store");

        return res.status(200).send(csv);
    } catch (err) {
        return next(err);
    }
}

// CREATE ----------------------------------------------------------------
async function createStudent(req, res, next) {
    try {
        const { errors, data } = validateStudent(req.body);

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        data.admissionInfo = data.admissionInfo || {};
        if (!data.admissionInfo.studentId) {
            const year = new Date().getUTCFullYear();
            data.admissionInfo.studentId = `STU-${year}-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
        }
        if (!data.admissionInfo.enrollmentStatus) {
            data.admissionInfo.enrollmentStatus = "active";
        }
        // Tenant ownership always comes from the signed-in account.
        data.instituteId = req.user && req.user.instituteId ? req.user.instituteId : null;

        let student;
        try {
            student = await Student.create(data);
        } catch (err) {
            if (isDuplicateStudentId(err)) return duplicateStudentId(res);
            throw err;
        }

        await activity.record({
            req,
            action: "student.create",
            entity: "student",
            entityId: student._id,
            description: `Added student ${student.name} (${student.grade}).`,
        });

        return res.status(201).json(student);
    } catch (err) {
        return next(err);
    }
}

// READ ONE --------------------------------------------------------------
async function getStudent(req, res, next) {
    try {
        if (!isValidObjectId(req.params.id)) {
            return invalidId(res);
        }

        const student = await Student.findOne({ _id: req.params.id, ...instituteScope(req) });

        if (!student) {
            return notFound(res);
        }

        return res.status(200).json(student);
    } catch (err) {
        return next(err);
    }
}

// UPDATE ----------------------------------------------------------------
async function updateStudent(req, res, next) {
    try {
        if (!isValidObjectId(req.params.id)) {
            return invalidId(res);
        }

        const { errors, data, unset = [] } = validateStudent(req.body, { partial: true });

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        const set = {};
        for (const [field, value] of Object.entries(data)) {
            const isPlainObject = value && Object.getPrototypeOf(value) === Object.prototype;
            if (isPlainObject) {
                for (const [nestedField, nestedValue] of Object.entries(value)) {
                    set[`${field}.${nestedField}`] = nestedValue;
                }
            } else {
                set[field] = value;
            }
        }

        const update = {};
        if (Object.keys(set).length > 0) update.$set = set;
        if (unset.length > 0) {
            update.$unset = Object.fromEntries(unset.map((path) => [path, 1]));
        }

        let student;
        try {
            student = await Student.findOneAndUpdate(
                { _id: req.params.id, ...instituteScope(req) },
                update,
                {
                    returnDocument: "after",
                    runValidators: true,
                }
            );
        } catch (err) {
            if (isDuplicateStudentId(err)) return duplicateStudentId(res);
            throw err;
        }

        if (!student) {
            return notFound(res);
        }

        await activity.record({
            req,
            action: "student.update",
            entity: "student",
            entityId: student._id,
            description: `Updated student ${student.name}.`,
        });

        return res.status(200).json(student);
    } catch (err) {
        return next(err);
    }
}

// DELETE ----------------------------------------------------------------
async function deleteStudent(req, res, next) {
    try {
        if (!isValidObjectId(req.params.id)) {
            return invalidId(res);
        }

        const student = await Student.findOneAndDelete({ _id: req.params.id, ...instituteScope(req) });

        if (!student) {
            return notFound(res);
        }

        await activity.record({
            req,
            action: "student.delete",
            entity: "student",
            entityId: student._id,
            description: `Deleted student ${student.name}.`,
        });

        return res.status(200).json({
            message: "Student deleted.",
            student,
        });
    } catch (err) {
        return next(err);
    }
}

module.exports = {
    listStudents,
    listGrades,
    exportStudents,
    createStudent,
    getStudent,
    updateStudent,
    deleteStudent,
};
