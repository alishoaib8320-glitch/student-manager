const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const statsController = require("../controllers/statsController");

// Dashboard analytics are view-only aggregates, so any signed-in role may
// read them (members see the same charts without the admin-only sections).
// The activity feed inside the payload is stripped for non-administrators
// in the controller.
router.get("/dashboard", authMiddleware, statsController.dashboard);

module.exports = router;
