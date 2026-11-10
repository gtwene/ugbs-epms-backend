const express = require("express");
const router = express.Router();
const auditController = require("../controllers/auditController");
const { authenticate, requireRoleOrPermission } = require("../middleware/auth");

router.use(authenticate);

// Restricted to Super Admin, CEO, and HR with audit permission
router.get(
  "/",
  requireRoleOrPermission(["SUPER_ADMIN", "CEO", "HR"], "audit.view"),
  auditController.list
);

router.get(
  "/stats",
  requireRoleOrPermission(["SUPER_ADMIN", "CEO", "HR"], "audit.view"),
  auditController.stats
);

router.post("/log", auditController.logManualEvent);

module.exports = router;
