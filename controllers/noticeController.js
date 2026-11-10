const noticeService = require("../services/noticeService");

function hasFullNoticeAccess(user) {
  return user.role === "SUPER_ADMIN" || (user.permissions || []).includes("notices.manage.all");
}

async function create(req, res) {
  try {
    const notice = await noticeService.createNotice({
      scope: req.body.scope,
      title: req.body.title,
      body: req.body.body,
      category: req.body.category,
      expiresAt: req.body.expiresAt,
      actingUser: req.user,
    });
    res.status(201).json(notice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const notice = await noticeService.updateNotice({
      noticeId: req.params.id,
      title: req.body.title,
      body: req.body.body,
      category: req.body.category,
      expiresAt: req.body.expiresAt,
      actingUser: req.user,
    });
    res.json(notice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function uploadAttachment(req, res) {
  try {
    const notice = await noticeService.uploadAttachment({
      noticeId: req.params.id,
      file: req.file,
      actingUser: req.user,
    });
    res.json(notice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const notice = await noticeService.getNoticeById(req.params.id);
    const isParticipant =
      notice.createdByEmployeeId === req.user.id ||
      notice.createdByBoardMemberId === req.user.boardMemberId ||
      notice.approverEmployeeId === req.user.id ||
      notice.approverBoardMemberId === req.user.boardMemberId;
    if (notice.status !== "PUBLISHED" && !isParticipant && !hasFullNoticeAccess(req.user)) {
      return res.status(403).json({ error: "You don't have access to this notice" });
    }
    res.json(notice);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function listPublished(req, res) {
  try {
    const notices = await noticeService.listPublished({
      scope: req.query.scope,
      month: req.query.month,
      posterName: req.query.posterName,
    });
    res.json(notices);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listMine(req, res) {
  try {
    const notices = await noticeService.listMine({ scope: req.query.scope, actingUser: req.user });
    res.json(notices);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function submit(req, res) {
  try {
    const notice = await noticeService.submitForApproval({
      noticeId: req.params.id,
      approverEmployeeId: req.body.approverEmployeeId,
      approverBoardMemberId: req.body.approverBoardMemberId,
      actingUser: req.user,
    });
    res.json(notice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function approve(req, res) {
  try {
    const notice = await noticeService.approveNotice({ noticeId: req.params.id, actingUser: req.user });
    res.json(notice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function decline(req, res) {
  try {
    const notice = await noticeService.declineNotice({
      noticeId: req.params.id,
      reason: req.body.reason,
      actingUser: req.user,
    });
    res.json(notice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function togglePin(req, res) {
  try {
    const notice = await noticeService.togglePin({
      noticeId: req.params.id,
      actingUser: req.user,
      hasFullAccess: hasFullNoticeAccess(req.user),
    });
    res.json(notice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    await noticeService.deleteNotice({
      noticeId: req.params.id,
      actingUser: req.user,
      hasFullAccess: hasFullNoticeAccess(req.user),
    });
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  create,
  update,
  uploadAttachment,
  getOne,
  listPublished,
  listMine,
  submit,
  approve,
  decline,
  togglePin,
  remove,
};