const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const studentController = require("../controllers/studentController");

// Any signed-in member can browse the student directory and read profiles
// (read-only). Creating, editing, deleting and exporting records stay
// restricted to administrators, checked against the current database role.
router.use(authMiddleware);

// NOTE: /export and /grades are registered before /:id so they are not
// swallowed by the parameterised route.

// EXPORT - download the student list as CSV (administrators only)
router.get("/export", requireRole("admin"), studentController.exportStudents);

// GRADES - distinct grades for the filter dropdown
router.get("/grades", studentController.listGrades);

// LIST - search / filter / sort / paginate (read-only for members)
router.get("/", studentController.listStudents);

// CREATE - add a new student (administrators only)
router.post("/", requireRole("admin"), studentController.createStudent);

// READ - one student by id (read-only for members)
router.get("/:id", studentController.getStudent);

// UPDATE - partial update by id (administrators only)
router.put("/:id", requireRole("admin"), studentController.updateStudent);

// DELETE - remove by id (administrators only)
router.delete("/:id", requireRole("admin"), studentController.deleteStudent);

module.exports = router;
