const boardMemberService = require("../services/boardMemberService");

async function create(req, res) {
  try {
    const boardMember = await boardMemberService.createBoardMember(req.body);
    res.status(201).json(boardMember);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const boardMembers = await boardMemberService.listBoardMembers(req.query);
    res.json(boardMembers);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getMe(req, res) {
  try {
    const boardMember = await boardMemberService.getBoardMemberById(req.user.boardMemberId);
    res.json(boardMember);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const boardMember = await boardMemberService.getBoardMemberById(req.params.id);
    res.json(boardMember);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const boardMember = await boardMemberService.updateBoardMember(req.params.id, req.body);
    res.json(boardMember);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function resetPassword(req, res) {
  try {
    const result = await boardMemberService.resetPassword(req.params.id);
    req.auditAction = "PASSWORD_RESET";
    req.auditModule = "BOARD";
    req.auditEntityId = String(req.params.id);
    if (result.target) {
      const actorName = req.user?.name || req.user?.firstName || "Admin";
      const actorRole = req.user?.role || "SUPER_ADMIN";
      req.auditDescription = `${actorName} (${actorRole}) triggered password reset for Board Member ${result.target.name} (${result.target.email})`;
      req.auditDetails = {
        actionType: "ADMIN_TRIGGERED_PASSWORD_RESET",
        target: result.target,
        deliveryChannels: result.deliveryChannels || ["EMAIL"],
      };
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deactivate(req, res) {
  try {
    const boardMember = await boardMemberService.archiveBoardMember(req.params.id);
    res.json(boardMember);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 16: same action, "archive" naming for the UI.
async function archive(req, res) {
  try {
    const boardMember = await boardMemberService.archiveBoardMember(req.params.id);
    res.json(boardMember);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function reactivate(req, res) {
  try {
    const boardMember = await boardMemberService.reactivateBoardMember(req.params.id);
    res.json(boardMember);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function declareConflictOfInterest(req, res) {
  try {
    const { description, decisionId } = req.body;
    const result = await boardMemberService.declareConflictOfInterest({
      boardMemberId: req.user.boardMemberId,
      description,
      decisionId,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, list, getOne, getMe, update, deactivate, archive, reactivate, declareConflictOfInterest, resetPassword };