const prisma = require("../config/prisma");
const { createApprovalChain } = require("./approvalService");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");

// item 7: board.manage permission holders can always manage minutes.
// Beyond that: a committee meeting's own SECRETARY (CommitteeRole) can
// write/edit/submit its minutes without needing board.manage at all, and
// any role whose name reads as a secretary (e.g. "SECRETARY",
// "BOARD_SECRETARY" — Super Admin can name it however they like) can do
// the same for board-wide meetings.
function isSecretaryRoleName(role) {
  return !!role && role.toUpperCase().includes("SECRETARY");
}

async function assertCanManageMinutes(boardMeetingId, actingUser) {
  if (!actingUser) throw new Error("Not authenticated");
  if (actingUser.role === "SUPER_ADMIN") return;
  if ((actingUser.permissions || []).includes("board.manage")) return;

  const meeting = await prisma.boardMeeting.findUnique({ where: { id: Number(boardMeetingId) } });
  if (!meeting) throw new Error("Meeting not found");

  if (meeting.scope === "COMMITTEE" && meeting.committeeId && actingUser.boardMemberId) {
    const membership = await prisma.committeeMembership.findUnique({
      where: {
        committeeId_boardMemberId: { committeeId: meeting.committeeId, boardMemberId: Number(actingUser.boardMemberId) },
      },
    });
    if (membership && membership.role === "SECRETARY") return;
  }

  if (meeting.scope === "BOARD" && isSecretaryRoleName(actingUser.role)) return;

  throw new Error("Only Board Management, this meeting's committee secretary, or the Board Secretary can manage minutes.");
}

async function createDraft({ boardMeetingId, content, editedByEmployeeId, actingUser }) {
  await assertCanManageMinutes(boardMeetingId, actingUser);
  const existing = await prisma.minutes.findUnique({ where: { boardMeetingId: Number(boardMeetingId) } });
  if (existing) throw new Error("Minutes already exist for this meeting — use editDraft instead");

  const minutes = await prisma.minutes.create({
    data: {
      boardMeetingId: Number(boardMeetingId),
      content,
      versions: {
        create: { content, editedByEmployeeId: editedByEmployeeId ? Number(editedByEmployeeId) : undefined },
      },
    },
    include: { versions: true },
  });

  return minutes;
}

async function editDraft({ minutesId, content, editedByEmployeeId, actingUser }) {
  const minutes = await prisma.minutes.findUnique({ where: { id: Number(minutesId) } });
  if (!minutes) throw new Error("Minutes not found");
  await assertCanManageMinutes(minutes.boardMeetingId, actingUser);
  if (minutes.status === "APPROVED") throw new Error("Approved minutes can no longer be edited");

  await prisma.minutesVersion.create({
    data: {
      minutesId: minutes.id,
      content,
      editedByEmployeeId: editedByEmployeeId ? Number(editedByEmployeeId) : undefined,
    },
  });

  return prisma.minutes.update({
    where: { id: minutes.id },
    data: { content },
  });
}

// item: committee meeting minutes/documents are private to that
// committee — a board member who isn't on this committee shouldn't see
// them, even though they can see board-wide meeting content. BOARD-scope
// meetings are untouched by this (still visible to any board member, per
// the existing route-level requireBoardOversight check).
async function assertCanViewMeetingContent(boardMeetingId, actingUser) {
  const meeting = await prisma.boardMeeting.findUnique({ where: { id: Number(boardMeetingId) } });
  if (!meeting) throw new Error("Meeting not found");
  if (meeting.scope !== "COMMITTEE") return; // BOARD-scope: unchanged, broader visibility stands

  if (!actingUser) throw new Error("Not authenticated");
  if (["SUPER_ADMIN", "BOARD_CHAIRMAN"].includes(actingUser.role)) return;
  if ((actingUser.permissions || []).includes("board.manage")) return;

  if (meeting.committeeId && actingUser.boardMemberId) {
    const membership = await prisma.committeeMembership.findUnique({
      where: {
        committeeId_boardMemberId: { committeeId: meeting.committeeId, boardMemberId: Number(actingUser.boardMemberId) },
      },
    });
    if (membership) return;
  }

  throw new Error("Only members of this committee can view its minutes and documents.");
}

async function getMinutesForMeeting(boardMeetingId, actingUser) {
  await assertCanViewMeetingContent(boardMeetingId, actingUser);
  const minutes = await prisma.minutes.findUnique({
    where: { boardMeetingId: Number(boardMeetingId) },
    include: {
      versions: { orderBy: { editedAt: "desc" } },
      approval: { include: { steps: true } },
    },
  });
  if (!minutes) throw new Error("No minutes found for this meeting yet");
  return minutes;
}

// item 7: attach an uploaded document (scanned/signed minutes, a Word
// file, etc) alongside the typed content — same auth rule as writing
// minutes text.
async function uploadDocument({ minutesId, file, actingUser }) {
  if (!file) throw new Error("No file provided");
  const minutes = await prisma.minutes.findUnique({ where: { id: Number(minutesId) } });
  if (!minutes) throw new Error("Minutes not found");
  await assertCanManageMinutes(minutes.boardMeetingId, actingUser);
  if (minutes.status === "APPROVED") throw new Error("Approved minutes can no longer be edited");

  const result = await uploadBufferToCloudinary(file.buffer, {
    folder: "ugbs-eppms/minutes",
    public_id: `minutes-${minutesId}-${Date.now()}`,
    mimetype: file.mimetype,
  });

  return prisma.minutes.update({
    where: { id: minutes.id },
    data: {
      documentUrl: result.secure_url,
      documentType: result.resource_type + "/" + result.format,
    },
  });
}

// approverSteps: ordered array of { employeeId } | { boardMemberId } — e.g.
// [{ employeeId: companySecretaryId }, { boardMemberId: chairmanBoardMemberId }]
async function submitForApproval({ minutesId, approverSteps, actingUser }) {
  const minutes = await prisma.minutes.findUnique({ where: { id: Number(minutesId) } });
  if (!minutes) throw new Error("Minutes not found");
  await assertCanManageMinutes(minutes.boardMeetingId, actingUser);

  await prisma.minutes.update({ where: { id: minutes.id }, data: { status: "UNDER_REVIEW" } });

  const approval = await createApprovalChain({
    entityType: "MINUTES",
    minutesId: minutes.id,
    approverSteps,
  });

  await prisma.minutes.update({ where: { id: minutes.id }, data: { approvalId: approval.id } });

  return { minutes, approval };
}

// Called after the approval chain resolves — marks the Minutes record
// APPROVED once the linked Approval reaches that status. Since actOnStep in
// approvalService doesn't know about Minutes-specific side effects, the
// controller calls this right after a successful act() on a MINUTES approval.
async function syncStatusFromApproval(minutesId) {
  const minutes = await prisma.minutes.findUnique({
    where: { id: Number(minutesId) },
    include: { approval: true },
  });
  if (!minutes || !minutes.approval) return minutes;

  if (minutes.approval.status === "APPROVED" && minutes.status !== "APPROVED") {
    return prisma.minutes.update({ where: { id: minutes.id }, data: { status: "APPROVED" } });
  }
  if (minutes.approval.status === "REJECTED" && minutes.status !== "DRAFT") {
    return prisma.minutes.update({ where: { id: minutes.id }, data: { status: "DRAFT" } });
  }
  return minutes;
}

module.exports = { createDraft, editDraft, getMinutesForMeeting, uploadDocument, submitForApproval, syncStatusFromApproval, assertCanManageMinutes, assertCanViewMeetingContent };