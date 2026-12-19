const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const statsController = require("../controllers/statsController");

// Dashboard analytics include student aggregates and recent profiles, so the
// route is administrator-only. requireRole re-reads the current role from the
// database instead of trusting the role claim in the JWT.
router.get("/dashboard", authMiddleware, requireRole("admin"), statsController.dashboard);

module.exports = router;
