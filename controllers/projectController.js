const projectService = require("../services/projectService");

async function create(req, res) {
  try {
    const project = await projectService.createProject({
      createdById: req.user.id,
      name: req.body.name,
      description: req.body.description,
      resourcesNeeded: req.body.resourcesNeeded,
      targetAmount: req.body.targetAmount,
      committeeId: req.body.committeeId,
      memberIds: req.body.memberIds,
      status: req.body.status, // item 4: "PIPELINE" to log a future project instead of starting active
    });
    res.status(201).json(project);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const project = await projectService.updateProject({
      projectId: req.params.id,
      actingEmployeeId: req.user.id,
      name: req.body.name,
      description: req.body.description,
      resourcesNeeded: req.body.resourcesNeeded,
      targetAmount: req.body.targetAmount,
      committeeId: req.body.committeeId,
    });
    res.json(project);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listMine(req, res) {
  try {
    const projects = await projectService.listMyProjects({
      employeeId: req.user.id,
      role: req.user.role,
      status: req.query.status, // item 4: ?status=PIPELINE for the pipeline list
    });
    res.json(projects);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const project = await projectService.getProjectById(req.params.id);
    res.json(project);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function addMember(req, res) {
  try {
    const membership = await projectService.addMember({
      projectId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
      employeeId: req.body.employeeId,
      role: req.body.role,
    });
    res.status(201).json(membership);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function removeMember(req, res) {
  try {
    await projectService.removeMember({
      projectId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
      employeeId: req.params.employeeId,
    });
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 3: current leader hands off to a fellow member.
async function reassignLeader(req, res) {
  try {
    const membership = await projectService.reassignLeader({
      projectId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
      newLeaderEmployeeId: req.body.employeeId,
    });
    res.json(membership);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function archive(req, res) {
  try {
    const project = await projectService.archiveProject({
      projectId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.json(project);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 4: pipeline -> active.
async function activate(req, res) {
  try {
    const project = await projectService.activateProject({
      projectId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.json(project);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// --- Fundraising contributions ---

async function pledge(req, res) {
  try {
    const contribution = await projectService.pledgeContribution({
      projectId: req.params.id,
      actingEmployeeId: req.user.id,
      actingBoardMemberId: req.user.boardMemberId,
      amount: req.body.amount,
      note: req.body.note,
    });
    res.status(201).json(contribution);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function markPaid(req, res) {
  try {
    const contribution = await projectService.markContributionPaid({
      contributionId: req.params.contributionId,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.json(contribution);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listContributions(req, res) {
  try {
    const result = await projectService.listContributions(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, update, listMine, getOne, addMember, removeMember, reassignLeader, archive, activate, pledge, markPaid, listContributions };