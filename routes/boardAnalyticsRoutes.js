const express = require("express");
const router = express.Router();
const boardAnalyticsController = require("../controllers/boardAnalyticsController");
const { authenticate, requireBoardMember } = require("../middleware/auth");

router.use(authenticate);

// item 2: a board member's own dashboard analytics.
router.get("/me", requireBoardMember, boardAnalyticsController.myAnalytics);

module.exports = router;