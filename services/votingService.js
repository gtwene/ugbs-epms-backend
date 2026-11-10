const prisma = require("../config/prisma");

async function openVote({ decisionId, votingType }) {
  return prisma.vote.create({
    data: { decisionId: Number(decisionId), votingType },
  });
}

// Casts a ballot, or records an excluded/blocked attempt if this board
// member has declared a conflict of interest specifically on this decision.
async function castBallot({ voteId, boardMemberId, choice }) {
  const vote = await prisma.vote.findUnique({ where: { id: Number(voteId) } });
  if (!vote) throw new Error("Vote not found");
  if (vote.status === "CLOSED") throw new Error("This vote is closed");

  const conflict = await prisma.conflictOfInterestDeclaration.findFirst({
    where: { boardMemberId: Number(boardMemberId), decisionId: vote.decisionId },
  });

  if (conflict) {
    return prisma.voteBallot.upsert({
      where: { voteId_boardMemberId: { voteId: vote.id, boardMemberId: Number(boardMemberId) } },
      update: { excludedForConflict: true, choice: null },
      create: { voteId: vote.id, boardMemberId: Number(boardMemberId), excludedForConflict: true },
    });
  }

  return prisma.voteBallot.upsert({
    where: { voteId_boardMemberId: { voteId: vote.id, boardMemberId: Number(boardMemberId) } },
    update: { choice, excludedForConflict: false },
    create: { voteId: vote.id, boardMemberId: Number(boardMemberId), choice },
  });
}

async function closeVote(voteId) {
  return prisma.vote.update({ where: { id: Number(voteId) }, data: { status: "CLOSED", closedAt: new Date() } });
}

// For OPEN/ELECTRONIC votes, returns per-member choices. For SECRET votes,
// returns only the tally — never who voted which way.
async function getVoteResult(voteId) {
  const vote = await prisma.vote.findUnique({
    where: { id: Number(voteId) },
    include: {
      ballots: {
        include: { boardMember: { select: { id: true, firstName: true, lastName: true } } },
      },
    },
  });
  if (!vote) throw new Error("Vote not found");

  const tally = { FOR: 0, AGAINST: 0, ABSTAIN: 0, excluded: 0 };
  for (const b of vote.ballots) {
    if (b.excludedForConflict) tally.excluded++;
    else if (b.choice) tally[b.choice]++;
  }

  if (vote.votingType === "SECRET") {
    return { id: vote.id, votingType: vote.votingType, status: vote.status, tally };
  }

  return {
    id: vote.id,
    votingType: vote.votingType,
    status: vote.status,
    tally,
    ballots: vote.ballots.map((b) => ({
      boardMember: b.boardMember,
      choice: b.excludedForConflict ? null : b.choice,
      excludedForConflict: b.excludedForConflict,
    })),
  };
}

async function listVotesForDecision(decisionId) {
  return prisma.vote.findMany({
    where: { decisionId: Number(decisionId) },
    orderBy: { openedAt: "desc" },
  });
}

module.exports = { openVote, castBallot, closeVote, getVoteResult, listVotesForDecision };