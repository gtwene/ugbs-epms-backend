const scheduleService = require("../services/scheduleService");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");

async function create(req, res) {
  try {
    let attachmentUrl, attachmentType;
    if (req.file) {
      const result = await uploadBufferToCloudinary(req.file.buffer, {
        folder: "gtdc-eppms/ceo-schedule",
        public_id: `schedule-${Date.now()}`,
        mimetype: req.file.mimetype,
      });
      attachmentUrl = result.secure_url;
      attachmentType = req.file.mimetype;
    }
    const item = await scheduleService.createItem({
      title: req.body.title,
      scheduledAt: req.body.scheduledAt,
      location: req.body.location,
      notes: req.body.notes,
      createdById: req.user.id,
      attachmentUrl,
      attachmentType,
    });
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    let attachmentUrl, attachmentType;
    if (req.file) {
      const result = await uploadBufferToCloudinary(req.file.buffer, {
        folder: "gtdc-eppms/ceo-schedule",
        public_id: `schedule-${req.params.id}-${Date.now()}`,
        mimetype: req.file.mimetype,
      });
      attachmentUrl = result.secure_url;
      attachmentType = req.file.mimetype;
    }
    const item = await scheduleService.updateItem({
      itemId: req.params.id,
      title: req.body.title,
      scheduledAt: req.body.scheduledAt,
      location: req.body.location,
      notes: req.body.notes,
      ...(attachmentUrl ? { attachmentUrl, attachmentType } : {}),
    });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    const result = await scheduleService.deleteItem(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const items = await scheduleService.list({ from: req.query.from, to: req.query.to });
    res.json(items);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getSettings(req, res) {
  try {
    const settings = await scheduleService.getReminderSettings();
    res.json(settings);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateSettings(req, res) {
  try {
    const settings = await scheduleService.updateReminderSettings(req.body);
    res.json(settings);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, update, remove, list, getSettings, updateSettings };