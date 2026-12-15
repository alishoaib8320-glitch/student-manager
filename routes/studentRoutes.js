const express = require("express");
const router = express.Router();

const Student = require("../models/Student");
const authMiddleware = require("../middlewares/authmiddleware");

// Every student route needs a valid JWT.
router.use(authMiddleware);

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/**
 * Validate and whitelist student input. Anything not in this list
 * (for example _id, __v or timestamps) is ignored, so a client cannot
 * overwrite fields it does not own.
 */
function validateStudent(body, { partial = false } = {}) {
    const errors = [];
    const data = {};
    const source = body && typeof body === "object" ? body : {};

    const has = (field) => Object.prototype.hasOwnProperty.call(source, field);
    const provided = ["name", "age", "grade"].filter(has);

    if (partial && provided.length === 0) {
        errors.push({ field: "body", message: "Provide at least one of: name, age, grade." });
    }

    if (has("name")) {
        const name = typeof source.name === "string" ? source.name.trim() : "";
        if (name.length < 2 || name.length > 80) {
            errors.push({ field: "name", message: "Name must be between 2 and 80 characters." });
        } else {
            data.name = name;
        }
    } else if (!partial) {
        errors.push({ field: "name", message: "Name is required." });
    }

    if (has("age")) {
        const raw = source.age;
        const age = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;

        if (typeof age !== "number" || !Number.isInteger(age) || age < 1 || age > 120) {
            errors.push({ field: "age", message: "Age must be a whole number between 1 and 120." });
        } else {
            data.age = age;
        }
    } else if (!partial) {
        errors.push({ field: "age", message: "Age is required." });
    }

    if (has("grade")) {
        const grade = typeof source.grade === "string" ? source.grade.trim() : "";
        if (grade.length < 1 || grade.length > 30) {
            errors.push({ field: "grade", message: "Grade must be between 1 and 30 characters." });
        } else {
            data.grade = grade;
        }
    } else if (!partial) {
        errors.push({ field: "grade", message: "Grade is required." });
    }

    return { errors, data };
}

function invalidId(res) {
    return res.status(400).json({ message: "Invalid student id." });
}

// CREATE - Add a new student
router.post("/", async (req, res, next) => {
    try {
        const { errors, data } = validateStudent(req.body);

        if (errors.length > 0) {
            return res.status(400).json({
                message: "Please fix the highlighted fields.",
                errors,
            });
        }

        const student = await Student.create(data);

        return res.status(201).json(student);
    } catch (err) {
        return next(err);
    }
});

// READ - Get all students
router.get("/", async (req, res, next) => {
    try {
        const students = await Student.find();

        return res.status(200).json(students);
    } catch (err) {
        return next(err);
    }
});

// READ - Get one student by ID
router.get("/:id", async (req, res, next) => {
    try {
        if (!OBJECT_ID_PATTERN.test(req.params.id)) {
            return invalidId(res);
        }

        const student = await Student.findById(req.params.id);

        if (!student) {
            return res.status(404).json({ message: "Student not found." });
        }

        return res.status(200).json(student);
    } catch (err) {
        return next(err);
    }
});

// UPDATE - Update a student
router.put("/:id", async (req, res, next) => {
    try {
        if (!OBJECT_ID_PATTERN.test(req.params.id)) {
            return invalidId(res);
        }

        const { errors, data } = validateStudent(req.body, { partial: true });

        if (errors.length > 0) {
            return res.status(400).json({
                message: "Please fix the highlighted fields.",
                errors,
            });
        }

        const student = await Student.findByIdAndUpdate(req.params.id, data, {
            new: true,
            runValidators: true,
        });

        if (!student) {
            return res.status(404).json({ message: "Student not found." });
        }

        return res.status(200).json(student);
    } catch (err) {
        return next(err);
    }
});

// DELETE - Delete a student
router.delete("/:id", async (req, res, next) => {
    try {
        if (!OBJECT_ID_PATTERN.test(req.params.id)) {
            return invalidId(res);
        }

        const student = await Student.findByIdAndDelete(req.params.id);

        if (!student) {
            return res.status(404).json({ message: "Student not found." });
        }

        return res.status(200).json({
            message: "Student deleted.",
            student,
        });
    } catch (err) {
        return next(err);
    }
});

module.exports = router;
