const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const statsController = require("../controllers/statsController");

// Dashboard aggregates include student-derived information.
router.get("/dashboard", authMiddleware, requireRole("admin"), statsController.dashboard);

module.exports = router;
