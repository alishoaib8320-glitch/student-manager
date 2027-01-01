const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const config = require("../config");
const studentController = require("../controllers/studentController");

// CSV export is admin-only and returns bulk PII; rate limit it to prevent
// scraping by a compromised admin token.
const exportLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: 10, // 10 exports per window per IP
    keyGenerator: (req) => `export|${req.ip}`,
    message: "Too many export requests. Please wait a few minutes.",
});

// Every student route requires a signed-in session. Reading the directory
// (list, search, filters, one profile) is open to all roles so members can
// view records; anything that changes data or leaves the app as a file
// export stays administrator-only. requireRole re-reads the current role
// from the database on every request, so JWT role claims are never trusted.
router.use(authMiddleware);

// NOTE: /export and /grades are registered before /:id so they are not
// swallowed by the parameterised route.

// EXPORT - download the student list as CSV (bulk data leaves the app, so
// this remains administrator-only even though members may view the same
// records on screen).
router.get("/export", requireRole("admin"), exportLimiter, studentController.exportStudents);

// GRADES - distinct grades for the filter dropdown
router.get("/grades", studentController.listGrades);

// LIST - search / filter / sort / paginate
router.get("/", studentController.listStudents);

// READ - one student by id
router.get("/:id", studentController.getStudent);

// CREATE - add a new student (administrator-only)
router.post("/", requireRole("admin"), studentController.createStudent);

// UPDATE - partial update by id (administrator-only)
router.put("/:id", requireRole("admin"), studentController.updateStudent);

// DELETE - remove by id (administrator-only)
router.delete("/:id", requireRole("admin"), studentController.deleteStudent);

module.exports = router;
