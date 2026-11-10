const prisma = require("../config/prisma");
const notificationService = require("../services/notificationService");

async function createAction({ decisionId, departmentId, responsibleEmployeeId, dueDate, budget, kpiId }) {
  return prisma.action.create({
    data: {
      decisionId: Number(decisionId),
      departmentId: departmentId ? Number(departmentId) : undefined,
      responsibleEmployeeId: responsibleEmployeeId ? Number(responsibleEmployeeId) : undefined,
      dueDate: dueDate ? new Date(dueDate) : undefined,
      budget,
      kpiId: kpiId ? Number(kpiId) : undefined,
    },
  });
}

async function updateProgress({ actionId, progressPercent, status, evidenceUrl, evidenceType }) {
  const data = {};
  if (progressPercent !== undefined) data.progressPercent = progressPercent;
  if (status) data.status = status;
  if (evidenceUrl) data.evidenceUrl = evidenceUrl;
  if (evidenceType) data.evidenceType = evidenceType;

  // Auto-complete: 100% progress with no explicit status change implies done
  if (progressPercent === 100 && !status) data.status = "COMPLETED";

  return prisma.action.update({ where: { id: Number(actionId) }, data });
}

async function listActionsForDepartment(departmentId) {
  return prisma.action.findMany({
    where: { departmentId: Number(departmentId) },
    include: { decision: true, responsibleEmployee: { select: { id: true, firstName: true, lastName: true } } },
    orderBy: { dueDate: "asc" },
  });
}

async function listActionsForEmployee(employeeId) {
  return prisma.action.findMany({
    where: { responsibleEmployeeId: Number(employeeId) },
    include: { decision: true },
    orderBy: { dueDate: "asc" },
  });
}

// Scans for actions due within `daysAhead` (default 3) that haven't been
// reminded yet, and notifies the responsible officer. Meant to be triggered
// by an external scheduler (e.g. Heroku Scheduler hitting a protected
// endpoint once a day) — this app has no built-in cron/job runner.
async function sendUpcomingDeadlineReminders(daysAhead = 3) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + daysAhead);

  const dueActions = await prisma.action.findMany({
    where: {
      status: { not: "COMPLETED" },
      dueDate: { lte: cutoff, gte: new Date() },
      reminderSentAt: null,
      responsibleEmployeeId: { not: null },
    },
    include: { decision: true },
  });

  let sent = 0;
  for (const action of dueActions) {
    await notificationService.notify(
      action.responsibleEmployeeId,
      "Action item due soon",
      `"${action.decision.title}" is due on ${action.dueDate.toLocaleDateString()}. Current progress: ${action.progressPercent}%.`
    );
    await prisma.action.update({ where: { id: action.id }, data: { reminderSentAt: new Date() } });
    sent++;
  }

  return { remindersSent: sent };
}

module.exports = {
  createAction,
  updateProgress,
  listActionsForDepartment,
  listActionsForEmployee,
  sendUpcomingDeadlineReminders,
};