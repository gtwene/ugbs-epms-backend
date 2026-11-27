const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const authRoutes = require("./routes/authRoutes");
const employeeRoutes = require("./routes/employeeRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const leaveRoutes = require("./routes/leaveRoutes");
const taskRoutes = require("./routes/taskRoutes");
const approvalRoutes = require("./routes/approvalRoutes");
const setupRoutes = require("./routes/setupRoutes");
const kpiRoutes = require("./routes/kpiRoutes");
const reportRoutes = require("./routes/reportRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const projectRoutes = require("./routes/projectRoutes"); // items 6/9/14: group projects
const aiPerformanceRoutes = require("./routes/aiPerformanceRoutes"); // item 12: AI report summaries

// Board Governance Module — Phase 1 + 2
const boardAuthRoutes = require("./routes/boardAuthRoutes");
const boardMemberRoutes = require("./routes/boardMemberRoutes");
const committeeRoutes = require("./routes/committeeRoutes");
const boardMeetingRoutes = require("./routes/boardMeetingRoutes");
const minutesRoutes = require("./routes/minutesRoutes");
const boardDocumentRoutes = require("./routes/boardDocumentRoutes");

// Board Governance Module — Phase 3-6
const decisionRoutes = require("./routes/decisionRoutes");
const actionRoutes = require("./routes/actionRoutes");
const votingRoutes = require("./routes/votingRoutes");
const mfaRoutes = require("./routes/mfaRoutes");
const boardEvaluationRoutes = require("./routes/boardEvaluationRoutes");
const boardAnalyticsRoutes = require("./routes/boardAnalyticsRoutes"); // item 2
const navItemRoutes = require("./routes/navItemRoutes");
const voucherRoutes = require("./routes/voucherRoutes");
const noticeRoutes = require("./routes/noticeRoutes");
const moneyRequestRoutes = require("./routes/moneyRequestRoutes");
const procurementRoutes = require("./routes/procurementRoutes");
const correspondenceRoutes = require("./routes/correspondenceRoutes");
const scheduleRoutes = require("./routes/scheduleRoutes");
const visitorLogRoutes = require("./routes/visitorLogRoutes");
const aiGovernanceRoutes = require("./routes/aiGovernanceRoutes");
const roleRoutes = require("./routes/roleRoutes");
const payslipRoutes = require("./routes/payslipRoutes");
const payrollRoutes = require("./routes/payrollRoutes");
const auditRoutes = require("./routes/auditRoutes");
const documentRoutes = require("./routes/documentRoutes");
const staffMeetingRoutes = require("./routes/staffMeetingRoutes");
const tourRoutes = require("./routes/tourRoutes");
const feedbackRoutes = require("./routes/feedbackRoutes");
const security2faRoutes = require("./routes/security2faRoutes");
const { auditMiddleware } = require("./middleware/auditMiddleware");

const app = express();

app.set('trust proxy', 1);

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(auditMiddleware);

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.use("/audit", auditRoutes);
app.use("/auth", authRoutes);
app.use("/employees", employeeRoutes);
app.use("/attendance", attendanceRoutes);
app.use("/leave", leaveRoutes);
app.use("/tasks", taskRoutes);
app.use("/approvals", approvalRoutes);
app.use("/setup", setupRoutes);
app.use("/kpis", kpiRoutes);
app.use("/reports", reportRoutes);
app.use("/notifications", notificationRoutes);
app.use("/projects", projectRoutes); // items 6/9/14
app.use("/ai/performance", aiPerformanceRoutes); // item 12

// Board Governance Module — Phase 1 + 2
app.use("/board/auth", boardAuthRoutes);
app.use("/board/members", boardMemberRoutes);
app.use("/board/committees", committeeRoutes);
app.use("/board/meetings", boardMeetingRoutes);
app.use("/board/minutes", minutesRoutes);
app.use("/board/documents", boardDocumentRoutes);

// Board Governance Module — Phase 3-6
app.use("/board/decisions", decisionRoutes);
app.use("/board/actions", actionRoutes);
app.use("/board/votes", votingRoutes);
app.use("/board/mfa", mfaRoutes);
app.use("/board/evaluations", boardEvaluationRoutes);
app.use("/board/analytics", boardAnalyticsRoutes); // item 2
app.use("/admin/nav-items", navItemRoutes);
app.use("/security-2fa", security2faRoutes);
app.use("/vouchers", voucherRoutes);
app.use("/notices", noticeRoutes);
app.use("/money-requests", moneyRequestRoutes);
app.use("/procurement", procurementRoutes);
app.use("/correspondence", correspondenceRoutes);
app.use("/ceo-schedule", scheduleRoutes);
app.use("/visitors", visitorLogRoutes);
app.use("/board/ai", aiGovernanceRoutes);
app.use("/admin", roleRoutes);
app.use("/payslips", payslipRoutes);
app.use("/payroll", payrollRoutes);
app.use("/documents", documentRoutes);
app.use("/staff-meetings", staffMeetingRoutes);
app.use("/tours", tourRoutes);
app.use("/feedback", feedbackRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// Central error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

module.exports = app;


// So In AccraByNight should have two options Scheduled and Curated. 