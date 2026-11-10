const minutesService = require("../services/minutesService");

async function createDraft(req, res) {
  try {
    const minutes = await minutesService.createDraft({
      boardMeetingId: req.body.boardMeetingId,
      content: req.body.content,
      editedByEmployeeId: req.user.id,
      actingUser: req.user,
    });
    res.status(201).json(minutes);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function editDraft(req, res) {
  try {
    const minutes = await minutesService.editDraft({
      minutesId: req.params.id,
      content: req.body.content,
      editedByEmployeeId: req.user.id,
      actingUser: req.user,
    });
    res.json(minutes);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getForMeeting(req, res) {
  try {
    const minutes = await minutesService.getMinutesForMeeting(req.params.boardMeetingId, req.user);
    res.json(minutes);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

// item 7: multipart upload — file arrives via multer as req.file
async function uploadDocument(req, res) {
  try {
    const minutes = await minutesService.uploadDocument({
      minutesId: req.params.id,
      file: req.file,
      actingUser: req.user,
    });
    res.json(minutes);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function submit(req, res) {
  try {
    const result = await minutesService.submitForApproval({
      minutesId: req.params.id,
      approverSteps: req.body.approverSteps,
      actingUser: req.user,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { createDraft, editDraft, getForMeeting, uploadDocument, submit };