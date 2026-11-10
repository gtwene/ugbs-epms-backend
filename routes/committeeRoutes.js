const express = require("express");
const router = express.Router();
const committeeController = require("../controllers/committeeController");
const { authenticate, requirePermission, requireBoardOversight } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post(
  "/",
  validate("createCommittee"),
  committeeController.create
);
router.get("/", requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), committeeController.list);
router.get("/:id", requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), committeeController.getOne);

router.post(
  "/:id/members",
  requirePermission("board.manage"),
  validate("addCommitteeMember"),
  committeeController.addMember
);
// item 15: no role/permission gate here beyond being authenticated — the
// service layer (assertCanAssignRoles) enforces that only that specific
// committee's chairperson, or Super Admin, can actually make this change.
router.put(
  "/:id/members/:boardMemberId/role",
  validate("updateCommitteeMemberRole"),
  committeeController.updateMemberRole
);

router.delete(
  "/:id/members/:boardMemberId",
  requirePermission("board.manage"),
  committeeController.removeMember
);

module.exports = router;