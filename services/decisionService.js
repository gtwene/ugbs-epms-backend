const prisma = require("../config/prisma");

async function createDecision({ resolutionNumber, boardMeetingId, title, details, dateApproved, budgetImplication }) {
  return prisma.decision.create({
    data: {
      resolutionNumber,
      boardMeetingId: boardMeetingId ? Number(boardMeetingId) : undefined,
      title,
      details,
      dateApproved: new Date(dateApproved),
      budgetImplication,
    },
  });
}

async function listDecisions({ status } = {}) {
  return prisma.decision.findMany({
    where: { status: status || undefined },
    include: { actions: true, boardMeeting: true },
    orderBy: { dateApproved: "desc" },
  });
}

async function getDecisionById(id) {
  const decision = await prisma.decision.findUnique({
    where: { id: Number(id) },
    include: {
      boardMeeting: true,
      actions: {
        include: {
          department: true,
          responsibleEmployee: { select: { id: true, firstName: true, lastName: true, email: true } },
          kpi: true,
        },
      },
      documents: true,
      // Deliberately NOT including ballots here — a SECRET vote's individual
      // choices must never appear outside getVoteResult(), which is the
      // only place that correctly withholds them. Only safe metadata
      // (status, type, timing) belongs on the decision itself.
      votes: {
        select: { id: true, votingType: true, status: true, openedAt: true, closedAt: true },
      },
    },
  });
  if (!decision) throw new Error("Decision not found");
  return decision;
}

async function updateDecisionStatus(id, status) {
  return prisma.decision.update({ where: { id: Number(id) }, data: { status } });
}

// Dashboard counts for the Chairman/CEO views — completed/in-progress/overdue/pending,
// computed off Actions (the trackable unit) rather than the Decision's own status field.
async function getDashboardSummary() {
  const actions = await prisma.action.findMany({ select: { status: true, dueDate: true } });
  const now = new Date();

  let completed = 0, inProgress = 0, overdue = 0, pending = 0;
  for (const a of actions) {
    const isOverdue = a.status !== "COMPLETED" && a.dueDate && a.dueDate < now;
    if (isOverdue) overdue++;
    else if (a.status === "COMPLETED") completed++;
    else if (a.status === "IN_PROGRESS") inProgress++;
    else pending++;
  }

  return { completed, inProgress, overdue, pending, total: actions.length };
}

module.exports = { createDecision, listDecisions, getDecisionById, updateDecisionStatus, getDashboardSummary };