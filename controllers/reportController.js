const reportService = require("../services/reportService");
const agencyReportService = require("../services/agencyReportService");
const budgetService = require("../services/budgetService");

async function attendanceSummary(req, res) {
  try {
    const { employeeId } = req.params;
    const { from, to } = req.query;
    const summary = await reportService.getAttendanceSummary(employeeId, from, to);
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function taskSummary(req, res) {
  try {
    const { employeeId } = req.params;
    const { from, to } = req.query;
    const summary = await reportService.getTaskCompletionSummary(employeeId, from, to);
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function departmentSummary(req, res) {
  try {
    const { departmentId } = req.params;
    const { from, to } = req.query;
    const summary = await reportService.getDepartmentSummary(departmentId, from, to);
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function companySummary(req, res) {
  try {
    const { from, to } = req.query;
    const summary = await reportService.getCompanySummary(from, to);
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// Super Admin / CEO company-wide analytics dashboard — attendance/task/
// leave/KPI rollups, department comparison, headcount, and 8-week trends,
// all in one call.
async function companyAnalytics(req, res) {
  try {
    const { period, from, to } = req.query;
    const analytics = await reportService.getCompanyAnalytics({ period, from, to });
    res.json(analytics);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 11: the logged-in employee's own bundled report — tasks, projects,
// approvals, and KPIs — for a chosen period (weekly/monthly/yearly, or an
// explicit from/to).
async function myFullReport(req, res) {
  try {
    const { period, from, to } = req.query;
    const report = await reportService.getMyFullReport({ employeeId: req.user.id, period, from, to });
    res.json(report);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function liveAttendance(req, res) {
  try {
    const roster = await reportService.getLiveAttendance();
    res.json(roster);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function liveTasks(req, res) {
  try {
    const roster = await reportService.getLiveTasks();
    res.json(roster);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function generateAgencyReport(req, res) {
  try {
    const result = await agencyReportService.generateAgencyReport(req.body);
    res.json(result);
  } catch (err) {
    const status = err.name === "ZodError" ? 422 : err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
}

async function generateAnnualBudget(req, res) {
  try {
    const result = await budgetService.generateAnnualBudget({ ...req.body, user: req.user });
    res.json(result);
  } catch (err) {
    const status = err.name === "ZodError" ? 422 : err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
}

module.exports = {
  attendanceSummary,
  taskSummary,
  departmentSummary,
  companySummary,
  companyAnalytics,
  myFullReport,
  liveAttendance,
  liveTasks,
  generateAgencyReport,
  generateAnnualBudget,
};