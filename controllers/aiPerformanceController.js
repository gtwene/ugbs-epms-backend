const aiPerformanceService = require("../services/aiPerformanceService");

// item 12: AI qualitative briefing + analytics for the logged-in employee's
// own report. On-demand only — returns 501 (matches aiGovernanceController's
// convention) if the AI provider isn't configured yet, rather than faking a
// result.
async function summarizeMine(req, res) {
  try {
    const { period, from, to } = req.query;
    const result = await aiPerformanceService.summarizeEmployeeReport({
      employeeId: req.user.id,
      period,
      from,
      to,
    });
    res.json(result);
  } catch (err) {
    res.status(501).json({ error: err.message });
  }
}

module.exports = { summarizeMine };