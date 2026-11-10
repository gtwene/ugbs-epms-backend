const prisma = require("../config/prisma");
const notificationService = require("./notificationService");
const dailyClient = require("../config/dailyClient");

// Board-wide meetings still require the broad board.manage permission
// (CEO/Deputy CEO/Super Admin by default, delegable to anyone). A
// committee-scoped meeting additionally opens up to that specific
// committee's own CHAIRPERSON — they don't need board.manage at all to
// start a meeting for their own committee to join.
async function assertCanCreateMeeting({ scope, committeeId, actingUser }) {
  if (!actingUser) throw new Error("Not authenticated");
  if (["SUPER_ADMIN", "BOARD_CHAIRMAN"].includes(actingUser.role)) return; // item 6: Board Chairman schedules board-wide too
  if ((actingUser.permissions || []).includes("board.manage")) return;

  if (scope === "COMMITTEE" && committeeId && actingUser.boardMemberId) {
    const membership = await prisma.committeeMembership.findUnique({
      where: {
        committeeId_boardMemberId: { committeeId: Number(committeeId), boardMemberId: Number(actingUser.boardMemberId) },
      },
    });
    if (membership && membership.role === "CHAIRPERSON") return;
  }

  throw new Error(
    scope === "COMMITTEE"
      ? "Only Board Management or that committee's own chairperson can schedule this meeting."
      : "Only Board Management can schedule a board-wide meeting."
  );
}

// Same rule, applied to an existing meeting (update/cancel/re-invite) —
// looks at the meeting's own scope/committeeId rather than a request body.
async function assertCanManageMeeting(meetingId, actingUser) {
  const meeting = await prisma.boardMeeting.findUnique({ where: { id: Number(meetingId) } });
  if (!meeting) throw new Error("Meeting not found");
  await assertCanCreateMeeting({ scope: meeting.scope, committeeId: meeting.committeeId, actingUser });
  return meeting;
}

async function createMeeting({ title, scope, committeeId, scheduledAt, location, mode, meetingLink, agenda, actingUser }) {
  await assertCanCreateMeeting({ scope, committeeId, actingUser });

  if (scope === "COMMITTEE" && !committeeId) {
    throw new Error("committeeId is required for a committee meeting");
  }

  const needsVideoLink = mode === "VIRTUAL" || mode === "HYBRID";
  const scheduledDate = new Date(scheduledAt);

  const meeting = await prisma.boardMeeting.create({
    data: {
      title,
      scope: scope || "BOARD",
      committeeId: committeeId ? Number(committeeId) : undefined,
      scheduledAt: scheduledDate,
      location,
      mode: mode || "IN_PERSON",
      meetingLink: needsVideoLink ? meetingLink : undefined, // may be overwritten below
      agenda,
    },
  });

  // If no link was manually supplied, auto-provision a Daily.co room —
  // this is the actual "use Daily.co" integration, not just a URL field.
  if (needsVideoLink && !meetingLink) {
    const roomName = `ugbs-meeting-${meeting.id}`;
    // Room stays joinable until 4 hours after the scheduled start, to allow
    // for meetings that run long.
    const expiresAt = new Date(scheduledDate.getTime() + 4 * 60 * 60 * 1000);

    const room = await dailyClient.createRoom({ name: roomName, expiresAt });

    if (!room) {
      // Daily.co isn't configured (no DAILY_API_KEY) and no manual link was
      // given — the meeting exists, but flag this clearly rather than
      // silently leaving a virtual meeting with no way to join it.
      throw new Error(
        "This is a virtual/hybrid meeting but Daily.co isn't configured (DAILY_API_KEY missing) and no meetingLink was provided. Set DAILY_API_KEY in .env, or pass a meetingLink manually."
      );
    }

    const updated = await prisma.boardMeeting.update({
      where: { id: meeting.id },
      data: { meetingLink: room.url, dailyRoomName: room.name },
    });
    await autoInviteQuietly(updated.id);
    return updated;
  }

  await autoInviteQuietly(meeting.id);
  return meeting;
}

// Auto-invites the right roster right after creation (committee members
// for a COMMITTEE meeting, the whole board for a BOARD meeting) — this is
// what makes "start a meeting for committee members to join" actually
// self-service instead of a two-step create-then-remember-to-invite flow.
// Swallows errors so a notification hiccup never undoes a meeting that
// already exists; inviteAttendees can always be called again manually via
// POST /:id/invite if this silently didn't go through.
async function autoInviteQuietly(meetingId) {
  try {
    await inviteAttendees(meetingId);
  } catch (err) {
    console.error(`Auto-invite failed for meeting ${meetingId}:`, err.message);
  }
}

async function listMeetings({ scope, committeeId } = {}) {
  return prisma.boardMeeting.findMany({
    where: {
      scope: scope || undefined,
      committeeId: committeeId ? Number(committeeId) : undefined,
    },
    include: { committee: true },
    orderBy: { scheduledAt: "desc" },
  });
}

async function getMeetingById(id) {
  const meeting = await prisma.boardMeeting.findUnique({
    where: { id: Number(id) },
    include: {
      committee: { include: { memberships: { select: { boardMemberId: true, role: true } } } },
      invitations: { include: { boardMember: { select: { id: true, firstName: true, lastName: true, email: true } } } },
      attendances: { include: { boardMember: { select: { id: true, firstName: true, lastName: true } } } },
      documents: true,
      minutes: true,
    },
  });
  if (!meeting) throw new Error("Meeting not found");
  return meeting;
}

// Edits an existing meeting. Handles the Daily.co room lifecycle correctly
// for the two ways a mode change matters:
//   - switching TO virtual/hybrid with no link yet -> provisions a room
//   - switching AWAY from virtual/hybrid -> deletes the now-unused room
async function updateMeeting(id, { title, scheduledAt, location, mode, meetingLink, agenda, actingUser }) {
  const existing = await assertCanManageMeeting(id, actingUser);
  if (existing.status === "CANCELLED") throw new Error("Can't edit a cancelled meeting");

  const nextMode = mode || existing.mode;
  const needsVideoLink = nextMode === "VIRTUAL" || nextMode === "HYBRID";
  const scheduledDate = scheduledAt ? new Date(scheduledAt) : existing.scheduledAt;

  const data = {
    title: title ?? existing.title,
    scheduledAt: scheduledDate,
    location: location ?? existing.location,
    mode: nextMode,
    agenda: agenda ?? existing.agenda,
  };

  if (!needsVideoLink && existing.dailyRoomName) {
    // Moved away from virtual/hybrid — the room's no longer needed.
    await dailyClient.deleteRoom(existing.dailyRoomName);
    data.meetingLink = null;
    data.dailyRoomName = null;
  } else if (needsVideoLink && !existing.meetingLink && !meetingLink) {
    // Newly needs a link and doesn't have one — provision one, same as at
    // creation time.
    const roomName = `ugbs-meeting-${existing.id}`;
    const expiresAt = new Date(scheduledDate.getTime() + 4 * 60 * 60 * 1000);
    const room = await dailyClient.createRoom({ name: roomName, expiresAt });
    if (!room) {
      throw new Error(
        "This is now a virtual/hybrid meeting but Daily.co isn't configured (DAILY_API_KEY missing) and no meetingLink was provided."
      );
    }
    data.meetingLink = room.url;
    data.dailyRoomName = room.name;
  } else if (meetingLink) {
    // Explicit override supplied.
    data.meetingLink = meetingLink;
  }

  return prisma.boardMeeting.update({ where: { id: existing.id }, data });
}

// Cancels a meeting, cleans up its Daily.co room if one exists, and
// notifies everyone who was invited.
async function cancelMeeting(id, actingUser) {
  await assertCanManageMeeting(id, actingUser);
  const meeting = await prisma.boardMeeting.findUnique({
    where: { id: Number(id) },
    include: { invitations: true },
  });
  if (!meeting) throw new Error("Meeting not found");
  if (meeting.status === "CANCELLED") return meeting; // already cancelled — idempotent

  if (meeting.dailyRoomName) {
    await dailyClient.deleteRoom(meeting.dailyRoomName);
  }

  const updated = await prisma.boardMeeting.update({
    where: { id: meeting.id },
    data: { status: "CANCELLED", meetingLink: null, dailyRoomName: null },
  });

  for (const invitation of meeting.invitations) {
    await notificationService.notifyBoardMember(
      invitation.boardMemberId,
      "Meeting cancelled",
      `"${meeting.title}" scheduled for ${meeting.scheduledAt.toLocaleString()} has been cancelled.`
    );
  }

  return updated;
}

// Invites either every active board member (BOARD scope) or every active
// member of the meeting's committee (COMMITTEE scope). Safe to call once
// after creating the meeting — skips anyone already invited.
async function inviteAttendees(meetingId) {
  const meeting = await prisma.boardMeeting.findUnique({ where: { id: Number(meetingId) } });
  if (!meeting) throw new Error("Meeting not found");

  let boardMemberIds;
  if (meeting.scope === "COMMITTEE") {
    const memberships = await prisma.committeeMembership.findMany({
      where: { committeeId: meeting.committeeId },
      select: { boardMemberId: true },
    });
    boardMemberIds = memberships.map((m) => m.boardMemberId);
  } else {
    const members = await prisma.boardMember.findMany({ where: { active: true }, select: { id: true } });
    boardMemberIds = members.map((m) => m.id);
  }

  const existing = await prisma.meetingInvitation.findMany({
    where: { boardMeetingId: meeting.id },
    select: { boardMemberId: true },
  });
  const alreadyInvited = new Set(existing.map((e) => e.boardMemberId));
  const toInvite = boardMemberIds.filter((id) => !alreadyInvited.has(id));

  await prisma.meetingInvitation.createMany({
    data: toInvite.map((boardMemberId) => ({ boardMeetingId: meeting.id, boardMemberId })),
  });

  for (const boardMemberId of toInvite) {
    const linkNote = meeting.meetingLink ? ` Join online: ${meeting.meetingLink}` : "";
    await notificationService.notifyBoardMember(
      boardMemberId,
      "Meeting invitation",
      `You've been invited to "${meeting.title}" on ${meeting.scheduledAt.toLocaleString()}.${linkNote}`
    );
  }

  return { invited: toInvite.length };
}

async function respondToInvitation({ boardMeetingId, boardMemberId, rsvpStatus, excuseReason }) {
  return prisma.meetingInvitation.update({
    where: {
      boardMeetingId_boardMemberId: {
        boardMeetingId: Number(boardMeetingId),
        boardMemberId: Number(boardMemberId),
      },
    },
    data: { rsvpStatus, excuseReason, respondedAt: new Date() },
  });
}

async function getMyInvitations(boardMemberId) {
  return prisma.meetingInvitation.findMany({
    where: { boardMemberId: Number(boardMemberId) },
    include: { boardMeeting: true },
    orderBy: { boardMeeting: { scheduledAt: "desc" } },
  });
}

module.exports = {
  createMeeting,
  listMeetings,
  getMeetingById,
  updateMeeting,
  cancelMeeting,
  inviteAttendees,
  assertCanManageMeeting,
  respondToInvitation,
  getMyInvitations,
};