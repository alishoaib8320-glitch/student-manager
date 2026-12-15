const express = require("express");
const router = express.Router();

const authMiddleware = require("../middlewares/authmiddleware");
const statsController = require("../controllers/statsController");

// Aggregated dashboard statistics (real data, computed in MongoDB).
router.get("/dashboard", authMiddleware, statsController.dashboard);

module.exports = router;
