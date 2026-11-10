const express = require("express");
const router = express.Router();
const reportController = require("../controllers/reportController");
const { authenticate, requirePermission, requireSupervisorOf } = require("../middleware/auth");
const rateLimit = require("express-rate-limit");

router.use(authenticate);

const agencyReportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many report-generation requests. Please try again later." },
});

// item 11: every logged-in employee can see their own full report — no
// special permission needed, this is "about me", not company-wide data.
router.get("/me", reportController.myFullReport);

// All of Modules 9-12 (weekly/monthly/quarterly/annual) are just this endpoint
// called with a different ?from=&to= range — the client decides the period.
router.get(
  "/attendance/:employeeId",
  requireSupervisorOf("employeeId", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  reportController.attendanceSummary
);
router.get(
  "/tasks/:employeeId",
  requireSupervisorOf("employeeId", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  reportController.taskSummary
);
router.get(
  "/department/:departmentId",
  requirePermission("reports.view.department"),
  reportController.departmentSummary
);
router.get(
  "/company",
  requirePermission("reports.view.company"),
  reportController.companySummary
);
router.get(
  "/company/analytics",
  requirePermission("reports.view.company"),
  reportController.companyAnalytics
);
router.post(
  "/agency/generate",
  requirePermission("reports.view.company"),
  agencyReportLimiter,
  reportController.generateAgencyReport
);
router.post(
  "/budget/generate",
  requirePermission("budget.generate"),
  agencyReportLimiter,
  reportController.generateAnnualBudget
);

// Live rosters — everyone's current status right now, not a date-range
// summary. Their own permissions so Super Admin can grant CEO, HR, or
// anyone this specific view without also handing over the company-wide
// historical reports above.
router.get("/attendance-live", requirePermission("attendance.view.live"), reportController.liveAttendance);
router.get("/tasks-live", requirePermission("tasks.view.live"), reportController.liveTasks);

module.exports = router;