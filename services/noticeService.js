const prisma = require("../config/prisma");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");
const notificationService = require("./notificationService");

const NOTICE_INCLUDE = {
  createdByEmployee: { select: { id: true, firstName: true, lastName: true } },
  createdByBoardMember: { select: { id: true, firstName: true, lastName: true } },
  approverEmployee: { select: { id: true, firstName: true, lastName: true } },
  approverBoardMember: { select: { id: true, firstName: true, lastName: true } },
};

function posterName(notice) {
  const who = notice.createdByEmployee || notice.createdByBoardMember;
  return who ? `${who.firstName} ${who.lastName}` : "Someone";
}

async function assertIsDraftOwner(notice, actingUser) {
  if (notice.status !== "DRAFT") {
    throw new Error("This notice is no longer a draft and can't be edited");
  }
  const isOwner =
    notice.createdByEmployeeId === actingUser.id || notice.createdByBoardMemberId === actingUser.boardMemberId;
  if (!isOwner) {
    throw new Error("Only whoever wrote this notice can edit it");
  }
}

// Staff and board notices are delegable separately — notices.staff.create
// and notices.board.create are two distinct permission keys, so Godfrey
// can let HR post to the staff board without automatically letting them
// post to the board one, and vice versa.
function assertCanPostToScope(scope, actingUser) {
  if (actingUser.role === "SUPER_ADMIN") return;
  const key = scope === "BOARD" ? "notices.board.create" : "notices.staff.create";
  if ((actingUser.permissions || []).includes(key)) return;
  throw new Error(`You don't have permission to post to the ${scope === "BOARD" ? "board" : "staff"} notice board`);
}

async function createNotice({ scope, title, body, category, expiresAt, actingUser }) {
  assertCanPostToScope(scope, actingUser);
  const notice = await prisma.notice.create({
    data: {
      scope,
      title,
      body,
      category,
      expiresAt: expiresAt ? new Date(expiresAt) : undefined,
      createdByEmployeeId: actingUser.id || undefined,
      createdByBoardMemberId: actingUser.boardMemberId || undefined,
    },
    include: NOTICE_INCLUDE,
  });
  return notice;
}

async function updateNotice({ noticeId, title, body, category, expiresAt, actingUser }) {
  const notice = await prisma.notice.findUnique({ where: { id: Number(noticeId) } });
  if (!notice) throw new Error("Notice not found");
  await assertIsDraftOwner(notice, actingUser);

  return prisma.notice.update({
    where: { id: notice.id },
    data: {
      title,
      body,
      category,
      expiresAt: expiresAt === null ? null : expiresAt ? new Date(expiresAt) : undefined,
    },
    include: NOTICE_INCLUDE,
  });
}

async function uploadAttachment({ noticeId, file, actingUser }) {
  if (!file) throw new Error("No file provided");
  const notice = await prisma.notice.findUnique({ where: { id: Number(noticeId) } });
  if (!notice) throw new Error("Notice not found");
  await assertIsDraftOwner(notice, actingUser);

  const result = await uploadBufferToCloudinary(file.buffer, {
    folder: "ugbs-eppms/notices",
    public_id: `notice-${noticeId}-${Date.now()}`,
    mimetype: file.mimetype,
  });

  return prisma.notice.update({
    where: { id: notice.id },
    data: { attachmentUrl: result.secure_url, attachmentType: file.mimetype },
    include: NOTICE_INCLUDE,
  });
}

async function getNoticeById(id) {
  const notice = await prisma.notice.findUnique({ where: { id: Number(id) }, include: NOTICE_INCLUDE });
  if (!notice) throw new Error("Notice not found");
  return notice;
}

// The default feed for a board: published, not-expired, pinned first then
// newest first.
async function listPublished({ scope, month, posterName }) {
  const now = new Date();
  const where = {
    scope,
    status: "PUBLISHED",
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };

  // month is "YYYY-MM" — filtered on approvedAt (when it actually went
  // live on the board), matching the list's own sort order below.
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [year, monthIndex] = month.split("-").map(Number);
    const start = new Date(year, monthIndex - 1, 1);
    const end = new Date(year, monthIndex, 1);
    where.approvedAt = { gte: start, lt: end };
  }

  let notices = await prisma.notice.findMany({
    where,
    include: NOTICE_INCLUDE,
    orderBy: [{ pinned: "desc" }, { approvedAt: "desc" }],
  });

  // Filtered here rather than in the query itself — the poster can be
  // either an Employee or a BoardMember, and matching a typed name
  // across both relations at once is simpler and just as correct done
  // after the fetch, especially once month has already narrowed things
  // down to a reasonable size.
  if (posterName && posterName.trim()) {
    const needle = posterName.trim().toLowerCase();
    notices = notices.filter((n) => {
      const who = n.createdByEmployee || n.createdByBoardMember;
      if (!who) return false;
      return `${who.firstName} ${who.lastName}`.toLowerCase().includes(needle);
    });
  }

  return notices;
}

// Drafts/pending notices you wrote or are the designated approver on — a
// personal "my notices" management view, since these don't show up on
// the public feed yet.
async function listMine({ scope, actingUser }) {
  return prisma.notice.findMany({
    where: {
      scope,
      status: { in: ["DRAFT", "PENDING_APPROVAL"] },
      OR: [
        { createdByEmployeeId: actingUser.id || undefined },
        { createdByBoardMemberId: actingUser.boardMemberId || undefined },
        { approverEmployeeId: actingUser.id || undefined },
        { approverBoardMemberId: actingUser.boardMemberId || undefined },
      ].filter((clause) => Object.values(clause)[0] !== undefined),
    },
    include: NOTICE_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
}

async function submitForApproval({ noticeId, approverEmployeeId, approverBoardMemberId, actingUser }) {
  const notice = await prisma.notice.findUnique({ where: { id: Number(noticeId) } });
  if (!notice) throw new Error("Notice not found");
  await assertIsDraftOwner(notice, actingUser);

  if (!approverEmployeeId && !approverBoardMemberId) {
    throw new Error("Choose who approves this notice before it goes live");
  }

  const updated = await prisma.notice.update({
    where: { id: notice.id },
    data: {
      status: "PENDING_APPROVAL",
      approverEmployeeId: approverEmployeeId || null,
      approverBoardMemberId: approverBoardMemberId || null,
      declineReason: null,
    },
    include: NOTICE_INCLUDE,
  });

  const notifyFn = approverEmployeeId ? notificationService.notify : notificationService.notifyBoardMember;
  await notifyFn(
    approverEmployeeId || approverBoardMemberId,
    "Notice awaiting your approval",
    `"${updated.title}" needs your sign-off before it goes on the ${updated.scope === "BOARD" ? "board" : "staff"} notice board.`
  );

  return updated;
}

async function approveNotice({ noticeId, actingUser }) {
  const notice = await prisma.notice.findUnique({ where: { id: Number(noticeId) } });
  if (!notice) throw new Error("Notice not found");
  if (notice.status !== "PENDING_APPROVAL") throw new Error("This notice isn't awaiting approval");

  const isApprover =
    notice.approverEmployeeId === actingUser.id || notice.approverBoardMemberId === actingUser.boardMemberId;
  if (!isApprover) throw new Error("This notice wasn't sent to you for approval");

  const updated = await prisma.notice.update({
    where: { id: notice.id },
    data: { status: "PUBLISHED", approvedAt: new Date() },
    include: NOTICE_INCLUDE,
  });

  const creatorId = updated.createdByEmployeeId || updated.createdByBoardMemberId;
  const notifyFn = updated.createdByEmployeeId ? notificationService.notify : notificationService.notifyBoardMember;
  await notifyFn(creatorId, "Notice published", `"${updated.title}" is now live on the notice board.`);

  return updated;
}

async function declineNotice({ noticeId, reason, actingUser }) {
  const notice = await prisma.notice.findUnique({ where: { id: Number(noticeId) } });
  if (!notice) throw new Error("Notice not found");
  if (notice.status !== "PENDING_APPROVAL") throw new Error("This notice isn't awaiting approval");

  const isApprover =
    notice.approverEmployeeId === actingUser.id || notice.approverBoardMemberId === actingUser.boardMemberId;
  if (!isApprover) throw new Error("This notice wasn't sent to you for approval");

  const updated = await prisma.notice.update({
    where: { id: notice.id },
    data: {
      status: "DRAFT",
      declineReason: reason || "Sent back for changes",
      approverEmployeeId: null,
      approverBoardMemberId: null,
    },
    include: NOTICE_INCLUDE,
  });

  const creatorId = updated.createdByEmployeeId || updated.createdByBoardMemberId;
  const notifyFn = updated.createdByEmployeeId ? notificationService.notify : notificationService.notifyBoardMember;
  await notifyFn(creatorId, "Notice sent back", `"${updated.title}" was declined: ${updated.declineReason}`);

  return updated;
}

// Pin/unpin and delete are housekeeping actions available any time after
// publish — a notice isn't an immutable audit record like a payment
// voucher, so these don't need to go through the approval dance again.
async function assertCanManagePublished(notice, actingUser, hasFullAccess) {
  if (hasFullAccess) return;
  const isOwner =
    notice.createdByEmployeeId === actingUser.id || notice.createdByBoardMemberId === actingUser.boardMemberId;
  if (!isOwner) throw new Error("Only whoever wrote this notice (or an admin) can manage it");
}

async function togglePin({ noticeId, actingUser, hasFullAccess }) {
  const notice = await prisma.notice.findUnique({ where: { id: Number(noticeId) } });
  if (!notice) throw new Error("Notice not found");
  await assertCanManagePublished(notice, actingUser, hasFullAccess);

  return prisma.notice.update({
    where: { id: notice.id },
    data: { pinned: !notice.pinned },
    include: NOTICE_INCLUDE,
  });
}

async function deleteNotice({ noticeId, actingUser, hasFullAccess }) {
  const notice = await prisma.notice.findUnique({ where: { id: Number(noticeId) } });
  if (!notice) throw new Error("Notice not found");
  await assertCanManagePublished(notice, actingUser, hasFullAccess);

  await prisma.notice.delete({ where: { id: notice.id } });
}

// Auto-posted activity entries — a task/project got logged, or a leave
// request was approved. Published immediately (no draft/approval dance;
// there's no one to approve a factual system event), always on the STAFF
// board since these are all staff-side activities. Swallows its own
// errors so a notice-posting hiccup never blocks the actual task/project/
// leave action that triggered it — this is a nice-to-have feed, not a
// critical path.
async function createSystemNotice({ title, body, category }) {
  try {
    return await prisma.notice.create({
      data: {
        scope: "STAFF",
        source: "SYSTEM",
        status: "PUBLISHED",
        title,
        body,
        category,
        approvedAt: new Date(),
      },
    });
  } catch (err) {
    console.error("Failed to post system notice:", err.message);
    return null;
  }
}

module.exports = {
  createNotice,
  updateNotice,
  uploadAttachment,
  getNoticeById,
  listPublished,
  listMine,
  submitForApproval,
  approveNotice,
  declineNotice,
  togglePin,
  deleteNotice,
  createSystemNotice,
  posterName,
};