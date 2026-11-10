const reportService = require("./reportService");

// item 12: same scaffolding pattern as aiGovernanceService.callLLM() —
// throws a clear "not configured" error until AI_PROVIDER_API_URL and
// AI_PROVIDER_API_KEY are set in .env, rather than silently returning fake
// output. Adjust the request/response shape to match whichever provider
// you pick.
async function callLLM(prompt) {
  if (!process.env.AI_PROVIDER_API_URL || !process.env.AI_PROVIDER_API_KEY) {
    throw new Error(
      "AI performance summaries aren't configured yet — set AI_PROVIDER_API_URL and AI_PROVIDER_API_KEY in .env, and adjust the request/response shape in aiPerformanceService.callLLM() to match whichever provider you pick."
    );
  }

  const response = await fetch(process.env.AI_PROVIDER_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.AI_PROVIDER_API_KEY}`,
    },
    body: JSON.stringify({ prompt }), // NOTE: adjust this body shape to match your chosen provider's API
  });

  if (!response.ok) {
    throw new Error(`AI provider request failed: ${response.status}`);
  }

  return response.json();
}

// Turns the numeric bundle from reportService.getMyFullReport() into a
// compact, LLM-friendly brief — deliberately just the numbers/labels the
// model needs, not the full nested Prisma objects (keeps the prompt small
// and avoids leaking unrelated internal fields).
function buildPromptFromReport(report) {
  const { attendance, tasks, kpis, projects, approvals, period, from, to } = report;

  const pendingApprovals = (approvals || []).filter((a) => a.status === "PENDING").length;
  const rejectedApprovals = (approvals || []).filter((a) => a.status === "REJECTED").length;

  return [
    `You are writing a short, plain-language performance briefing for one employee, covering the period "${period}" (${new Date(from).toDateString()} to ${new Date(to).toDateString()}).`,
    `Attendance: ${attendance.present}/${attendance.totalDays} days present, ${attendance.late} late, ${attendance.absent} absent (attendance rate: ${attendance.attendanceRate != null ? Math.round(attendance.attendanceRate * 100) + "%" : "n/a"}).`,
    `Tasks: ${tasks.totalTasks} total, ${tasks.verified} verified/completed, ${tasks.rejected} rejected, ${tasks.pending} still pending (completion rate: ${tasks.completionRate != null ? Math.round(tasks.completionRate * 100) + "%" : "n/a"}).`,
    `KPIs: average score ${kpis.averageScore != null ? kpis.averageScore.toFixed(2) : "n/a"} across ${kpis.targets.length} target(s).`,
    `Projects: currently on ${projects.length} project(s).`,
    `Approvals: ${pendingApprovals} pending, ${rejectedApprovals} rejected, out of ${approvals.length} tracked.`,
    "",
    "Write: (1) a short qualitative briefing (2-4 sentences, plain language, no jargon) covering overall performance, and (2) a bullet list of 2-4 notable trends, strengths, or concerns grounded ONLY in the numbers above. Do not invent facts not present in the data.",
  ].join("\n");
}

// item 12: generates the qualitative briefing + analytics on top of a
// report already produced by reportService.getMyFullReport(). Kept as a
// separate on-demand call (not automatic) so it only runs — and only costs
// tokens/latency — when someone actually asks for it.
async function summarizeEmployeeReport({ employeeId, period, from, to }) {
  const report = await reportService.getMyFullReport({ employeeId, period, from, to });
  const prompt = buildPromptFromReport(report);
  const aiResult = await callLLM(prompt);
  return { report, summary: aiResult };
}

module.exports = { summarizeEmployeeReport, buildPromptFromReport };