const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const activityController = require("../controllers/activityController");

// Activity descriptions may include student names and protected changes.
router.get("/", authMiddleware, requireRole("admin"), activityController.listActivity);

module.exports = router;
