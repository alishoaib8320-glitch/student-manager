const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const studentController = require("../controllers/studentController");

// Student records contain private personal, guardian, and academic data.
// Enforce administrator access once for every route, including CSV export.
router.use(authMiddleware, requireRole("admin"));

// NOTE: /export and /grades are registered before /:id so they are not
// swallowed by the parameterised route.

// EXPORT - download the student list as CSV (supports search/grade filters)
router.get("/export", studentController.exportStudents);

// GRADES - distinct grades for the filter dropdown
router.get("/grades", studentController.listGrades);

// LIST - search / filter / sort / paginate
router.get("/", studentController.listStudents);

// CREATE - add a new student
router.post("/", studentController.createStudent);

// READ - one student by id
router.get("/:id", studentController.getStudent);

// UPDATE - partial update by id
router.put("/:id", studentController.updateStudent);

// DELETE - remove by id
router.delete("/:id", studentController.deleteStudent);

module.exports = router;
