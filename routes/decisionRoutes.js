const express = require("express");
const router = express.Router();
const decisionController = require("../controllers/decisionController");
const { authenticate, requirePermission, requireBoardOversight } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post(
  "/",
  requirePermission("board.decisions.manage"),
  validate("createDecision"),
  decisionController.create
);
router.get("/", requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), decisionController.list);
router.get(
  "/dashboard",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  decisionController.dashboard
);
router.get("/:id", requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), decisionController.getOne);
router.put(
  "/:id/status",
  requirePermission("board.decisions.manage"),
  validate("updateDecisionStatus"),
  decisionController.updateStatus
);

module.exports = router;