const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const activityController = require("../controllers/activityController");

// Paginated activity log.
router.get("/", authMiddleware, activityController.listActivity);

module.exports = router;
