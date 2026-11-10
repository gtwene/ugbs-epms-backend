const aiGovernanceService = require("../services/aiGovernanceService");

async function overdueDecisions(req, res) {
  try {
    const result = await aiGovernanceService.detectOverdueDecisions();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function search(req, res) {
  try {
    const result = await aiGovernanceService.searchDecisions(req.query.q || "");
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function related(req, res) {
  try {
    const result = await aiGovernanceService.findRelatedPastDecisions(req.params.decisionId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function summarize(req, res) {
  try {
    const result = await aiGovernanceService.summarizeBoardPapers(req.body.text);
    res.json(result);
  } catch (err) {
    res.status(501).json({ error: err.message });
  }
}

async function agenda(req, res) {
  try {
    const result = await aiGovernanceService.generateAgenda(req.params.boardMeetingId);
    res.json(result);
  } catch (err) {
    res.status(501).json({ error: err.message });
  }
}

async function draftMinutes(req, res) {
  try {
    const result = await aiGovernanceService.draftMinutes(req.params.boardMeetingId, req.body.notes);
    res.json(result);
  } catch (err) {
    res.status(501).json({ error: err.message });
  }
}

module.exports = { overdueDecisions, search, related, summarize, agenda, draftMinutes };