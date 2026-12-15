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
        filter.name = { $regex: escapeRegex(search), $options: "i" };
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

        const [total, students] = await Promise.all([
            Student.countDocuments(filter),
            Student.find(filter)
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
        const grades = await Student.distinct("grade");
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

        const students = await Student.find(filter)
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

        const student = await Student.create(data);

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

        const student = await Student.findById(req.params.id);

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

        const { errors, data } = validateStudent(req.body, { partial: true });

        if (errors.length > 0) {
            return validationError(res, errors);
        }

        const student = await Student.findByIdAndUpdate(req.params.id, data, {
            returnDocument: "after",
            runValidators: true,
        });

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

        const student = await Student.findByIdAndDelete(req.params.id);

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
