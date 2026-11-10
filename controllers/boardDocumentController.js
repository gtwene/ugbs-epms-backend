const boardDocumentService = require("../services/boardDocumentService");

async function upload(req, res) {
  try {
    const document = await boardDocumentService.uploadDocument({
      title: req.body.title,
      file: req.file,
      boardMeetingId: req.body.boardMeetingId,
      actingUser: req.user,
    });
    res.status(201).json(document);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const documents = await boardDocumentService.listDocuments({
      boardMeetingId: req.query.boardMeetingId,
      actingUser: req.user,
    });
    res.json(documents);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    await boardDocumentService.deleteDocument(req.params.id);
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { upload, list, remove };