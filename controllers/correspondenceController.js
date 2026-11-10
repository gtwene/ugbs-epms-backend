const correspondenceService = require("../services/correspondenceService");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");

async function log(req, res) {
  try {
    let attachmentUrl, attachmentType;
    if (req.file) {
      const result = await uploadBufferToCloudinary(req.file.buffer, {
        folder: "gtdc-eppms/correspondence",
        public_id: `correspondence-${Date.now()}`,
        mimetype: req.file.mimetype,
      });
      attachmentUrl = result.secure_url;
      attachmentType = req.file.mimetype;
    }
    const item = await correspondenceService.log({
      direction: req.body.direction,
      channel: req.body.channel,
      priority: req.body.priority,
      subject: req.body.subject,
      details: req.body.details,
      fromOrTo: req.body.fromOrTo,
      loggedById: req.user.id,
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
    const item = await correspondenceService.update({
      correspondenceId: req.params.id,
      actingEmployeeId: req.user.id,
      direction: req.body.direction,
      channel: req.body.channel,
      priority: req.body.priority,
      subject: req.body.subject,
      details: req.body.details,
      fromOrTo: req.body.fromOrTo,
    });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function submit(req, res) {
  try {
    const item = await correspondenceService.submit({
      correspondenceId: req.params.id,
      actingEmployeeId: req.user.id,
    });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function assign(req, res) {
  try {
    const item = await correspondenceService.assign({
      correspondenceId: req.params.id,
      actingEmployeeId: req.user.id,
      actingPermissions: req.user.permissions,
      targetEmployeeId: req.body.targetEmployeeId,
      dueDate: req.body.dueDate,
    });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const items = await correspondenceService.list();
    res.json(items);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { log, update, submit, assign, list };