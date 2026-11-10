const express = require("express");
const router = express.Router();
const aiGovernanceController = require("../controllers/aiGovernanceController");
const { authenticate, requireBoardOversight } = require("../middleware/auth");

router.use(authenticate);
router.use(requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"));

// Deterministic — fully functional
router.get("/overdue-decisions", aiGovernanceController.overdueDecisions);
router.get("/search", aiGovernanceController.search);
router.get("/related/:decisionId", aiGovernanceController.related);

// Generative — scaffolded, need AI_PROVIDER_API_URL/AI_PROVIDER_API_KEY configured
router.post("/summarize", aiGovernanceController.summarize);
router.post("/agenda/:boardMeetingId", aiGovernanceController.agenda);
router.post("/draft-minutes/:boardMeetingId", aiGovernanceController.draftMinutes);

module.exports = router;