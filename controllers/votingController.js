const votingService = require("../services/votingService");

async function open(req, res) {
  try {
    const vote = await votingService.openVote(req.body);
    res.status(201).json(vote);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function castBallot(req, res) {
  try {
    const ballot = await votingService.castBallot({
      voteId: req.params.id,
      boardMemberId: req.user.boardMemberId,
      choice: req.body.choice,
    });
    res.status(201).json(ballot);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function close(req, res) {
  try {
    const vote = await votingService.closeVote(req.params.id);
    res.json(vote);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getResult(req, res) {
  try {
    const result = await votingService.getVoteResult(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listForDecision(req, res) {
  try {
    const votes = await votingService.listVotesForDecision(req.params.decisionId);
    res.json(votes);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { open, castBallot, close, getResult, listForDecision };