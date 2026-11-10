const decisionService = require("../services/decisionService");

async function create(req, res) {
  try {
    const decision = await decisionService.createDecision(req.body);
    res.status(201).json(decision);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const decisions = await decisionService.listDecisions(req.query);
    res.json(decisions);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const decision = await decisionService.getDecisionById(req.params.id);
    res.json(decision);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function updateStatus(req, res) {
  try {
    const decision = await decisionService.updateDecisionStatus(req.params.id, req.body.status);
    res.json(decision);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function dashboard(req, res) {
  try {
    const summary = await decisionService.getDashboardSummary();
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, list, getOne, updateStatus, dashboard };