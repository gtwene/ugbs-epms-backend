const taskService = require("../services/taskService");

async function create(req, res) {
  try {
    const task = await taskService.createTask({
      requesterId: req.user.id,
      requesterPermissions: req.user.permissions,
      targetEmployeeId: req.body.targetEmployeeId,
      title: req.body.title,
      description: req.body.description,
      dueDate: req.body.dueDate,
      designatedApproverId: req.body.designatedApproverId, // item 5
      projectId: req.body.projectId, // item 6/9
      resourcesNeeded: req.body.resourcesNeeded, // item 10
      kpiTargetId: req.body.kpiTargetId,
      kpiTargetContribution: req.body.kpiTargetContribution,
    });
    res.status(201).json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const task = await taskService.updateTask({
      taskId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
      title: req.body.title,
      description: req.body.description,
      dueDate: req.body.dueDate,
      resourcesNeeded: req.body.resourcesNeeded,
      designatedApproverId: req.body.designatedApproverId,
      projectId: req.body.projectId,
      kpiTargetId: req.body.kpiTargetId,
      kpiTargetContribution: req.body.kpiTargetContribution,
    });
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    await taskService.deleteTask({
      taskId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.json({ success: true, message: "Task deleted successfully" });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function assignedByMe(req, res) {
  try {
    const tasks = await taskService.getTasksAssignedBy(req.user.id);
    res.json(tasks);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function start(req, res) {
  try {
    const task = await taskService.startTask({ taskId: req.params.id, employeeId: req.user.id });
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateProgress(req, res) {
  try {
    const task = await taskService.updateProgress({
      taskId: req.params.id,
      employeeId: req.user.id,
      progressPercent: req.body.progressPercent,
    });
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateExecutionProgress(req, res) {
  try {
    const task = await taskService.updateExecutionProgress({
      taskId: req.params.id,
      employeeId: req.user.id,
      progressPercent: req.body.progressPercent,
    });
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function complete(req, res) {
  try {
    const task = await taskService.completeTask({
      taskId: req.params.id,
      employeeId: req.user.id,
      outcome: req.body.outcome, // only meaningful for a CHECKLIST-linked KPI target
    });
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function addEvidence(req, res) {
  try {
    const evidence = await taskService.addEvidence({
      ...req.body,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.status(201).json(evidence);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// Handles multipart/form-data upload — file arrives via multer as req.file
async function uploadEvidence(req, res) {
  try {
    const { taskId } = req.body;
    const evidence = await taskService.uploadEvidenceFile({
      taskId,
      file: req.file,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.status(201).json(evidence);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// Handles multiple files multipart upload — files arrive via multer as req.files
async function uploadMultipleEvidence(req, res) {
  try {
    const { taskId } = req.body;
    const evidence = await taskService.uploadMultipleEvidenceFiles({
      taskId,
      files: req.files,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.status(201).json(evidence);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deleteEvidence(req, res) {
  try {
    await taskService.deleteEvidence({
      evidenceId: req.params.evidenceId,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
    });
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function submit(req, res) {
  try {
    const result = await taskService.submitTask({
      ...req.body,
      actingEmployeeId: req.user.id,
      actingPermissions: req.user.permissions,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 2: GET /tasks/me (active only, default) or GET /tasks/me?archived=true (Task History)
async function myTasks(req, res) {
  try {
    const tasks = await taskService.getTasksForEmployee(req.user.id, { archived: req.query.archived });
    res.json(tasks);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// Employee detail page: an admin/supervisor viewing someone else's tasks —
// access is gated by requireSupervisorOf on the route, same rule as the
// aggregated /reports/tasks/:employeeId endpoint.
async function tasksForEmployee(req, res) {
  try {
    const tasks = await taskService.getTasksForEmployee(req.params.employeeId, { archived: req.query.archived });
    res.json(tasks);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 1: a project's shared task list, for any fellow member.
async function tasksForProject(req, res) {
  try {
    const tasks = await taskService.getTasksForProject(req.params.projectId, req.user.id, req.user.role);
    res.json(tasks);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function addUpdate(req, res) {
  try {
    const update = await taskService.addUpdate({
      taskId: req.params.id,
      actingEmployeeId: req.user.id,
      actingRole: req.user.role,
      note: req.body.note || req.body.message,
    });
    res.status(201).json(update);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  create,
  update,
  remove,
  start,
  updateProgress,
  updateExecutionProgress,
  complete,
  addEvidence,
  uploadEvidence,
  uploadMultipleEvidence,
  deleteEvidence,
  submit,
  myTasks,
  tasksForEmployee,
  tasksForProject,
  assignedByMe,
  addUpdate,
};