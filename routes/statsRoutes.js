const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const requireRole = require("../middlewares/requireRole");
const statsController = require("../controllers/statsController");

// Dashboard aggregates are readable by any signed-in member. requireRole()
// refreshes the role from the database so activity data is only included for
// current administrators (see statsController.dashboard).
router.get("/dashboard", authMiddleware, requireRole(), statsController.dashboard);

module.exports = router;
