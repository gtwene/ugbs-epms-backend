const auditService = require("../services/auditService");

async function list(req, res) {
  try {
    const result = await auditService.listLogs(req.query);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function stats(req, res) {
  try {
    const data = await auditService.getAuditStats();
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function logManualEvent(req, res) {
  try {
    const user = req.user;
    const { action, module, entityId, description, details } = req.body;

    const record = await auditService.record({
      actorId: user.id,
      actorName: `${user.firstName || user.role} ${user.lastName || ""}`.trim(),
      actorEmail: user.email,
      actorRole: user.role,
      ipAddress: req.headers["x-forwarded-for"] || req.socket?.remoteAddress || req.ip,
      userAgent: req.headers["user-agent"],
      action,
      module,
      entityId,
      description,
      details,
      status: "SUCCESS",
    });

    res.status(201).json(record);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  list,
  stats,
  logManualEvent,
};
