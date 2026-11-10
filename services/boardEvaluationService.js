const prisma = require("../config/prisma");

async function submitEvaluation({
  cycle,
  evaluationType,
  targetBoardMemberId,
  committeeId,
  submittedByBoardMemberId,
  responses,
  overallScore,
}) {
  return prisma.boardEvaluation.create({
    data: {
      cycle,
      evaluationType,
      targetBoardMemberId: targetBoardMemberId ? Number(targetBoardMemberId) : undefined,
      committeeId: committeeId ? Number(committeeId) : undefined,
      submittedByBoardMemberId: Number(submittedByBoardMemberId),
      responses,
      overallScore,
    },
  });
}

async function listEvaluations({ cycle, evaluationType, targetBoardMemberId, committeeId } = {}) {
  return prisma.boardEvaluation.findMany({
    where: {
      cycle: cycle || undefined,
      evaluationType: evaluationType || undefined,
      targetBoardMemberId: targetBoardMemberId ? Number(targetBoardMemberId) : undefined,
      committeeId: committeeId ? Number(committeeId) : undefined,
    },
    include: {
      targetBoardMember: { select: { id: true, firstName: true, lastName: true } },
      submittedByBoardMember: { select: { id: true, firstName: true, lastName: true } },
      committee: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

// Simple governance compliance score for a cycle — average of all overallScore
// values submitted, where present.
async function getCycleSummary(cycle) {
  const evaluations = await prisma.boardEvaluation.findMany({
    where: { cycle },
    select: { overallScore: true, evaluationType: true },
  });

  const scored = evaluations.filter((e) => e.overallScore != null);
  const avgScore = scored.length > 0 ? scored.reduce((sum, e) => sum + e.overallScore, 0) / scored.length : null;

  return { cycle, totalSubmissions: evaluations.length, avgScore };
}

module.exports = { submitEvaluation, listEvaluations, getCycleSummary };