const express = require("express");
const router = express.Router();
const employeeController = require("../controllers/employeeController");
const { authenticate, requireRole, requirePermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

// Read-only directory — any authenticated employee can see who's who
// (needed to pick teammates when creating a project, adding a project
// member, assigning a task, etc). Only the write actions below stay
// role-gated; viewing the list itself isn't a management action.
router.get("/", employeeController.list);
router.get("/next-staff-id", employeeController.nextStaffId);
router.get("/my-team", employeeController.myTeam);
router.get("/:id", employeeController.getOne);
router.put("/:id", requireRole("HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), employeeController.update);
router.delete("/:id", requireRole("HR", "CEO", "SUPER_ADMIN"), employeeController.deactivate);
router.post("/:id/archive", requireRole("HR", "CEO", "SUPER_ADMIN"), employeeController.archive); // item 16
router.post("/:id/reactivate", requireRole("HR", "CEO", "SUPER_ADMIN"), employeeController.reactivate); // item 16
router.put(
  "/:id/leave-quota",
  requirePermission("employees.leave-quota.manage"),
  validate("setAnnualLeaveDays"),
  employeeController.setAnnualLeaveDays
); // item 7
router.post(
  "/:id/reset-password",
  requirePermission("employees.password.reset"),
  employeeController.resetPassword
);

module.exports = router;