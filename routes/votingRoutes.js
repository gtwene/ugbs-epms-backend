const express = require("express");
const router = express.Router();
const votingController = require("../controllers/votingController");
const { authenticate, requirePermission, requireBoardMember, requireBoardOversight } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post(
  "/",
  requirePermission("board.decisions.manage"),
  validate("openVote"),
  votingController.open
);
router.post("/:id/ballot", requireBoardMember, validate("castBallot"), votingController.castBallot);
router.post("/:id/close", requirePermission("board.decisions.manage"), votingController.close);
router.get(
  "/:id/result",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  votingController.getResult
);
router.get(
  "/decision/:decisionId",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  votingController.listForDecision
);

module.exports = router;