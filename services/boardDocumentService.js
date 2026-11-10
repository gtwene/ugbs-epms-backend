const prisma = require("../config/prisma");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");
const minutesService = require("./minutesService");

// boardMeetingId is optional — a document can be tied to a specific
// meeting (board pack for that session) or general (a policy, a template)
// with no meeting link at all. When it IS tied to a meeting, the same
// rule as minutes applies: that meeting's secretary (or board.manage)
// uploads, everyone else just reads.
async function uploadDocument({ title, file, boardMeetingId, actingUser }) {
  if (!file) throw new Error("No file provided");
  if (!title) throw new Error("A title is required");

  if (boardMeetingId) {
    await minutesService.assertCanManageMinutes(boardMeetingId, actingUser);
  } else {
    // A general document (no meeting link, e.g. a policy or template) —
    // unchanged from before: board.manage/Super Admin only.
    const isAuthorized =
      actingUser &&
      (actingUser.role === "SUPER_ADMIN" || (actingUser.permissions || []).includes("board.manage"));
    if (!isAuthorized) {
      throw new Error("Only Board Management can upload a general document.");
    }
  }

  const result = await uploadBufferToCloudinary(file.buffer, {
    folder: "gtdc-eppms/board-documents",
    public_id: `board-doc-${Date.now()}`,
    mimetype: file.mimetype,
  });

  return prisma.boardDocument.create({
    data: {
      title,
      fileUrl: result.secure_url,
      fileType: result.resource_type + "/" + result.format,
      boardMeetingId: boardMeetingId ? Number(boardMeetingId) : undefined,
    },
  });
}

// Documents tied to a COMMITTEE meeting are private to that committee —
// same rule as minutes. General documents (no meeting link) and BOARD-
// meeting documents keep their existing broader visibility.
async function listDocuments({ boardMeetingId, actingUser } = {}) {
  if (boardMeetingId) {
    await minutesService.assertCanViewMeetingContent(boardMeetingId, actingUser);
    return prisma.boardDocument.findMany({
      where: { boardMeetingId: Number(boardMeetingId) },
      include: { boardMeeting: { select: { id: true, title: true, scheduledAt: true } } },
      orderBy: { uploadedAt: "desc" },
    });
  }

  // No meeting filter — this is the general Document Library. Fetch
  // everything, then hide anything tied to a COMMITTEE meeting the
  // acting user isn't a member of, rather than leaking it through the
  // unfiltered list.
  const documents = await prisma.boardDocument.findMany({
    include: {
      boardMeeting: { select: { id: true, title: true, scheduledAt: true, scope: true, committeeId: true } },
    },
    orderBy: { uploadedAt: "desc" },
  });

  const isAdmin =
    actingUser &&
    (["SUPER_ADMIN", "BOARD_CHAIRMAN"].includes(actingUser.role) || (actingUser.permissions || []).includes("board.manage"));
  if (isAdmin) return documents;

  const myCommitteeIds = actingUser?.boardMemberId
    ? new Set(
        (
          await prisma.committeeMembership.findMany({
            where: { boardMemberId: Number(actingUser.boardMemberId) },
            select: { committeeId: true },
          })
        ).map((m) => m.committeeId)
      )
    : new Set();

  return documents.filter((d) => {
    if (!d.boardMeeting || d.boardMeeting.scope !== "COMMITTEE") return true; // general or board-wide — visible
    return d.boardMeeting.committeeId && myCommitteeIds.has(d.boardMeeting.committeeId);
  });
}

async function deleteDocument(id) {
  const doc = await prisma.boardDocument.findUnique({ where: { id: Number(id) } });
  if (!doc) throw new Error("Document not found");
  await prisma.boardDocument.delete({ where: { id: doc.id } });
  return doc;
}

module.exports = { uploadDocument, listDocuments, deleteDocument };