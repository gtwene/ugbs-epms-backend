const committeeService = require("../services/committeeService");

async function create(req, res) {
  try {
    const committee = await committeeService.createCommittee({ ...req.body, actingUser: req.user });
    res.status(201).json(committee);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const committees = await committeeService.listCommittees();
    res.json(committees);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const committee = await committeeService.getCommitteeById(req.params.id);
    res.json(committee);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function addMember(req, res) {
  try {
    const membership = await committeeService.addMember({
      committeeId: req.params.id,
      boardMemberId: req.body.boardMemberId,
      role: req.body.role,
    });
    res.status(201).json(membership);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 15: the committee's own chairperson (or Super Admin) reassigns a
// member's role within that committee.
async function updateMemberRole(req, res) {
  try {
    const membership = await committeeService.updateMemberRole({
      committeeId: req.params.id,
      boardMemberId: req.params.boardMemberId,
      role: req.body.role,
      actingBoardMemberId: req.user.boardMemberId,
      actingRole: req.user.role,
    });
    res.json(membership);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function removeMember(req, res) {
  try {
    await committeeService.removeMember({
      committeeId: req.params.id,
      boardMemberId: req.params.boardMemberId,
    });
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, list, getOne, addMember, updateMemberRole, removeMember };