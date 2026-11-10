const prisma = require("../config/prisma");

// item 2: everything a board member's own dashboard needs — their
// personal meeting attendance and voting participation, plus board-wide
// decision/action/committee stats that any board member can already see
// elsewhere in the app (this just brings it together with charts).
async function getMyBoardAnalytics(boardMemberId) {
  const id = Number(boardMemberId);
  if (!id) throw new Error("Not a board member account");

  const [invitations, attendanceRecords, ballots, decisionCounts, actionCounts, committeeCount, upcomingMeetings] =
    await Promise.all([
      prisma.meetingInvitation.findMany({
        where: { boardMemberId: id },
        include: { boardMeeting: { select: { id: true, title: true, scheduledAt: true, scope: true, status: true } } },
        orderBy: { boardMeeting: { scheduledAt: "desc" } },
      }),
      prisma.meetingAttendance.findMany({
        where: { boardMemberId: id },
        include: { boardMeeting: { select: { scheduledAt: true } } },
        orderBy: { boardMeeting: { scheduledAt: "asc" } },
      }),
      prisma.voteBallot.findMany({
        where: { boardMemberId: id },
        include: { vote: { include: { decision: { select: { title: true } } } } },
        orderBy: { castAt: "desc" },
      }),
      prisma.decision.groupBy({ by: ["status"], _count: true }),
      prisma.action.groupBy({ by: ["status"], _count: true }),
      prisma.committeeMembership.count({ where: { boardMemberId: id } }),
      prisma.boardMeeting.count({ where: { scheduledAt: { gte: new Date() }, status: { not: "CANCELLED" } } }),
    ]);

  // --- Personal meeting attendance ---
  const rsvpCounts = { ACCEPTED: 0, DECLINED: 0, PENDING: 0 };
  for (const inv of invitations) rsvpCounts[inv.rsvpStatus] = (rsvpCounts[inv.rsvpStatus] || 0) + 1;

  const attendanceCounts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0, VIRTUAL: 0 };
  for (const a of attendanceRecords) attendanceCounts[a.status] = (attendanceCounts[a.status] || 0) + 1;
  const attendedCount = attendanceCounts.PRESENT + attendanceCounts.LATE + attendanceCounts.VIRTUAL;
  const attendanceRate = attendanceRecords.length > 0 ? attendedCount / attendanceRecords.length : null;

  // Attendance trend — one point per meeting actually held so far, in order.
  const attendanceTrend = attendanceRecords.map((a, i) => ({
    label: `#${i + 1}`,
    value: ["PRESENT", "LATE", "VIRTUAL"].includes(a.status) ? 1 : 0,
  }));

  // --- Personal voting participation ---
  const ballotCounts = { FOR: 0, AGAINST: 0, ABSTAIN: 0 };
  let excludedForConflict = 0;
  let castCount = 0;
  for (const b of ballots) {
    if (b.excludedForConflict) {
      excludedForConflict++;
    } else if (b.choice) {
      ballotCounts[b.choice] = (ballotCounts[b.choice] || 0) + 1;
      castCount++;
    }
  }
  const votingParticipationRate = ballots.length > 0 ? castCount / ballots.length : null;

  // --- Board-wide stats (any board member can already see this data
  // elsewhere — this just charts it) ---
  const decisions = { PENDING: 0, IN_PROGRESS: 0, COMPLETED: 0, OVERDUE: 0 };
  for (const d of decisionCounts) decisions[d.status] = d._count;
  const actions = { PENDING: 0, IN_PROGRESS: 0, COMPLETED: 0, OVERDUE: 0 };
  for (const a of actionCounts) actions[a.status] = a._count;

  return {
    myAttendance: {
      rsvpCounts,
      attendanceCounts,
      attendanceRate,
      totalMeetingsInvited: invitations.length,
      trend: attendanceTrend,
    },
    myVoting: {
      ballotCounts,
      excludedForConflict,
      votingParticipationRate,
      totalVotesEligible: ballots.length,
      recentBallots: ballots.slice(0, 8).map((b) => ({
        decisionTitle: b.vote.decision.title,
        choice: b.choice,
        excludedForConflict: b.excludedForConflict,
        castAt: b.castAt,
      })),
    },
    boardWide: {
      decisions,
      actions,
      committeeMemberships: committeeCount,
      upcomingMeetings,
    },
  };
}

module.exports = { getMyBoardAnalytics };