const express = require("express");
const router = express.Router();
const boardMemberController = require("../controllers/boardMemberController");
const { authenticate, requireRoleOrPermission, requireBoardMember, requirePermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post(
  "/",
  requirePermission("board.members.manage"),
  validate("createBoardMember"),
  boardMemberController.create
);
router.get("/", requireRoleOrPermission(["HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"], "board.view"), boardMemberController.list);

// Self-service routes — must come before "/:id" or Express matches "me" as
// an :id parameter instead.
router.get("/me", requireBoardMember, boardMemberController.getMe);
router.post(
  "/me/conflict-of-interest",
  requireBoardMember,
  validate("conflictOfInterest"),
  boardMemberController.declareConflictOfInterest
);

router.get("/:id", requireRoleOrPermission(["HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"], "board.view"), boardMemberController.getOne);
router.put("/:id", requirePermission("board.members.manage"), boardMemberController.update);
router.delete("/:id", requirePermission("board.members.manage"), boardMemberController.deactivate);
router.post("/:id/archive", requirePermission("board.members.manage"), boardMemberController.archive); // item 16
router.post("/:id/reactivate", requirePermission("board.members.manage"), boardMemberController.reactivate); // item 16
router.post("/:id/reset-password", requirePermission("board.members.password.reset"), boardMemberController.resetPassword);

module.exports = router;