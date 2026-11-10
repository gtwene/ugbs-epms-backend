const express = require("express");
const router = express.Router();
const roleController = require("../controllers/roleController");
const { authenticate, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

// Reading the role list is needed by anyone who assigns roles when creating
// employees/board members (HR/Deputy CEO/CEO), not just Super Admin —
// otherwise they'd have no way to know what role names even exist.
router.get("/roles", requireRole("HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), roleController.listRoles);

// Everything else — actually creating, editing, deleting roles, or managing
// the permission catalog — stays Super Admin only.
router.use(requireRole("SUPER_ADMIN"));

router.post("/roles", validate("createRole"), roleController.createRole);
router.get("/roles/:id", roleController.getRole);
router.put("/roles/:id", validate("updateRole"), roleController.updateRole);
router.delete("/roles/:id", roleController.deleteRole);
router.put("/roles/:id/permissions", validate("setRolePermissions"), roleController.setPermissions);
router.post("/roles/:id/assign-employee", validate("assignRole"), roleController.assignToEmployee);
router.post("/roles/:id/assign-board-member", validate("assignRole"), roleController.assignToBoardMember);

router.post("/permissions", validate("createPermission"), roleController.createPermission);
router.get("/permissions", roleController.listPermissions);

module.exports = router;