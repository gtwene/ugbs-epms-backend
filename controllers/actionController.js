const actionService = require("../services/actionService");

async function create(req, res) {
  try {
    const action = await actionService.createAction(req.body);
    res.status(201).json(action);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateProgress(req, res) {
  try {
    const action = await actionService.updateProgress({ actionId: req.params.id, ...req.body });
    res.json(action);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listForDepartment(req, res) {
  try {
    const actions = await actionService.listActionsForDepartment(req.params.departmentId);
    res.json(actions);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listForEmployee(req, res) {
  try {
    const actions = await actionService.listActionsForEmployee(req.user.id);
    res.json(actions);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function sendReminders(req, res) {
  try {
    const result = await actionService.sendUpcomingDeadlineReminders(req.query.daysAhead ? Number(req.query.daysAhead) : undefined);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, updateProgress, listForDepartment, listForEmployee, sendReminders };