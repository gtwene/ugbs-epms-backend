const boardEvaluationService = require("../services/boardEvaluationService");

async function submit(req, res) {
  try {
    const evaluation = await boardEvaluationService.submitEvaluation({
      ...req.body,
      submittedByBoardMemberId: req.user.boardMemberId,
    });
    res.status(201).json(evaluation);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const evaluations = await boardEvaluationService.listEvaluations(req.query);
    res.json(evaluations);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function cycleSummary(req, res) {
  try {
    const summary = await boardEvaluationService.getCycleSummary(req.params.cycle);
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { submit, list, cycleSummary };