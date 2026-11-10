const express = require("express");
const router = express.Router();
const actionController = require("../controllers/actionController");
const { authenticate, requirePermission, requireRoleOrPermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post(
  "/",
  requirePermission("board.decisions.manage"),
  validate("createAction"),
  actionController.create
);
router.put("/:id/progress", validate("updateActionProgress"), actionController.updateProgress);
router.get("/me", actionController.listForEmployee);
router.get("/department/:departmentId", actionController.listForDepartment);

// Meant to be hit by an external scheduler (e.g. Heroku Scheduler) once a
// day. HR doesn't hold board.decisions.manage by default (that permission
// covers creating/managing decisions, broader than HR's current narrow
// role here) — this specific route keeps HR's existing access via the
// role fallback, without granting HR the full permission.
router.post(
  "/send-reminders",
  requireRoleOrPermission(["HR"], "board.decisions.manage"),
  actionController.sendReminders
);

module.exports = router;