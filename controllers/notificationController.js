const notificationService = require("../services/notificationService");

async function myNotifications(req, res) {
  try {
    const notifications = await notificationService.listForEmployee(req.user.id, req.query);
    res.json(notifications);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function markRead(req, res) {
  try {
    const notification = await notificationService.markRead(req.params.id);
    res.json(notification);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { myNotifications, markRead };
