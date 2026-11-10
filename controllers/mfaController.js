const mfaService = require("../services/mfaService");

async function beginEnrollment(req, res) {
  try {
    const result = await mfaService.beginEnrollment(req.user.boardMemberId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function confirmEnrollment(req, res) {
  try {
    const result = await mfaService.confirmEnrollment({
      boardMemberId: req.user.boardMemberId,
      token: req.body.token,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function disable(req, res) {
  try {
    const result = await mfaService.disableMfa(req.user.boardMemberId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { beginEnrollment, confirmEnrollment, disable };