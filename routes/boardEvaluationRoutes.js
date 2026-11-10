const express = require("express");
const router = express.Router();
const boardEvaluationController = require("../controllers/boardEvaluationController");
const { authenticate, requireBoardMember, requireBoardOversight } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post("/", requireBoardMember, validate("submitEvaluation"), boardEvaluationController.submit);
router.get(
  "/",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  boardEvaluationController.list
);
router.get(
  "/cycle/:cycle/summary",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  boardEvaluationController.cycleSummary
);

module.exports = router;