const express = require("express");
const router = express.Router();
const aiPerformanceController = require("../controllers/aiPerformanceController");
const { authenticate } = require("../middleware/auth");

router.use(authenticate);

// item 12: on-demand AI summary of my own report — "about me", same
// no-special-permission rule as /reports/me.
router.post("/me/summary", aiPerformanceController.summarizeMine);

module.exports = router;