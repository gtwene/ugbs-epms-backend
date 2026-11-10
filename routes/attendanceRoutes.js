const express = require("express");
const router = express.Router();
const attendanceController = require("../controllers/attendanceController");
const { authenticate, requireSupervisorOf } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post("/checkin", validate("checkIn"), attendanceController.checkIn);
router.post("/checkout", validate("checkOut"), attendanceController.checkOut);
router.get("/me", attendanceController.myAttendance);
// Employee detail page — same access rule as /reports/attendance/:employeeId:
// that employee's actual supervisor, or HR-tier and above.
router.get(
  "/employee/:employeeId",
  requireSupervisorOf("employeeId", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  attendanceController.attendanceForEmployee
);

module.exports = router;