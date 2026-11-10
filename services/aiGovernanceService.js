const prisma = require("../config/prisma");

// --- Fully deterministic — no LLM needed for these ---

async function detectOverdueDecisions() {
  const now = new Date();
  const overdueActions = await prisma.action.findMany({
    where: { status: { not: "COMPLETED" }, dueDate: { lt: now } },
    include: {
      decision: true,
      responsibleEmployee: { select: { id: true, firstName: true, lastName: true } },
      department: true,
    },
  });

  return overdueActions.map((a) => ({
    decisionTitle: a.decision.title,
    resolutionNumber: a.decision.resolutionNumber,
    dueDate: a.dueDate,
    daysOverdue: Math.floor((now - a.dueDate) / (1000 * 60 * 60 * 24)),
    responsibleEmployee: a.responsibleEmployee,
    department: a.department,
    progressPercent: a.progressPercent,
  }));
}

// Plain keyword search across resolution number/title/details — not
// semantic search, but genuinely useful without needing an LLM at all.
async function searchDecisions(query) {
  return prisma.decision.findMany({
    where: {
      OR: [
        { resolutionNumber: { contains: query } },
        { title: { contains: query } },
        { details: { contains: query } },
      ],
    },
    orderBy: { dateApproved: "desc" },
  });
}

// Heuristic, not true semantic comparison: surfaces past decisions that
// share notable words with the given one's title, as a starting point for
// "have we decided something like this before?" — flag clearly to users
// that this is keyword overlap, not AI-driven similarity.
async function findRelatedPastDecisions(decisionId) {
  const decision = await prisma.decision.findUnique({ where: { id: Number(decisionId) } });
  if (!decision) throw new Error("Decision not found");

  const keywords = decision.title
    .split(/\s+/)
    .filter((w) => w.length > 4) // skip short/common words
    .slice(0, 5);

  if (keywords.length === 0) return [];

  return prisma.decision.findMany({
    where: {
      id: { not: decision.id },
      OR: keywords.map((k) => ({ title: { contains: k } })),
    },
    orderBy: { dateApproved: "desc" },
    take: 10,
  });
}

// --- Generative features — SCAFFOLDED ONLY ---
// These need an actual LLM call. callLLM() is a thin wrapper you point at
// whichever provider you choose (Anthropic, OpenAI, etc.) by setting
// AI_PROVIDER_API_URL and AI_PROVIDER_API_KEY in .env. Until those are set,
// every function below throws a clear "not configured" error rather than
// silently returning fake output.

async function callLLM(prompt) {
  if (!process.env.AI_PROVIDER_API_URL || !process.env.AI_PROVIDER_API_KEY) {
    throw new Error(
      "AI Governance Assistant generative features aren't configured yet — set AI_PROVIDER_API_URL and AI_PROVIDER_API_KEY in .env, and adjust the request/response shape in aiGovernanceService.callLLM() to match whichever provider you pick."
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

async function summarizeBoardPapers(documentText) {
  return callLLM(`Summarize the following board paper for a board meeting:\n\n${documentText}`);
}

async function generateAgenda(boardMeetingId) {
  const meeting = await prisma.boardMeeting.findUnique({ where: { id: Number(boardMeetingId) } });
  if (!meeting) throw new Error("Meeting not found");
  return callLLM(`Draft a board meeting agenda for "${meeting.title}" scheduled ${meeting.scheduledAt}.`);
}

async function draftMinutes(boardMeetingId, notes) {
  const meeting = await prisma.boardMeeting.findUnique({ where: { id: Number(boardMeetingId) } });
  if (!meeting) throw new Error("Meeting not found");
  return callLLM(`Draft formal board meeting minutes for "${meeting.title}" based on these notes:\n\n${notes}`);
}

module.exports = {
  detectOverdueDecisions,
  searchDecisions,
  findRelatedPastDecisions,
  summarizeBoardPapers,
  generateAgenda,
  draftMinutes,
};