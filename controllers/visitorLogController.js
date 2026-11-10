const visitorLogService = require("../services/visitorLogService");

async function checkIn(req, res) {
  try {
    const entry = await visitorLogService.checkIn({
      visitorName: req.body.visitorName,
      organization: req.body.organization,
      purpose: req.body.purpose,
      hostEmployeeId: req.body.hostEmployeeId,
      loggedById: req.user.id,
    });
    res.status(201).json(entry);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function checkOut(req, res) {
  try {
    const entry = await visitorLogService.checkOut(req.params.id);
    res.json(entry);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const entries = await visitorLogService.list({ date: req.query.date });
    res.json(entries);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { checkIn, checkOut, list };