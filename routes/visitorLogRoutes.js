const express = require("express");
const router = express.Router();
const visitorLogController = require("../controllers/visitorLogController");
const { authenticate, requirePermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

// Shared read access — reception (who also logs entries) plus anyone
// holding the read-only viewer permission (HR, Exec Sec).
router.get(
  "/",
  (req, res, next) => {
    const perms = req.user.permissions || [];
    if (req.user.role === "SUPER_ADMIN" || perms.includes("visitors.manage") || perms.includes("visitors.view")) {
      return next();
    }
    return res.status(403).json({ error: "You don't have access to the visitor log" });
  },
  visitorLogController.list
);

router.post("/", requirePermission("visitors.manage"), validate("visitorCheckIn"), visitorLogController.checkIn);
router.post("/:id/checkout", requirePermission("visitors.manage"), visitorLogController.checkOut);

module.exports = router;