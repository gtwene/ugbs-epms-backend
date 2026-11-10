const prisma = require("../config/prisma");
const { createApprovalChain } = require("./approvalService");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");
const notificationService = require("./notificationService");
const noticeService = require("./noticeService");
const { effectiveKpiWeight, computeAchievementRatio } = require("../utils/kpiScoring");
const { escalateGateBreach } = require("./kpiService");

// targetEmployeeId is optional — omit it (or pass your own id) to create a
// task for yourself, exactly as before. Passing someone else's id assigns
// it to them instead, but only if you're actually authorized to: either
// you're their direct supervisor (supervisorId match — this is what makes
// "any employee anyone is supervising" work, regardless of the supervisor's
// own role), or you hold tasks.assign.any (e.g. CEO/Deputy CEO by default,
// delegable to anyone via Roles & Permissions).
// item 5: designatedApproverId lets the assigner (e.g. CEO) pre-choose who
// reviews/verifies this specific task, instead of that being decided later
// at submission time. projectId/resourcesNeeded support items 6/9/10 —
// scoping a task to a group Project and noting what it needs to get done.
async function createTask({
  requesterId,
  requesterPermissions,
  targetEmployeeId,
  title,
  description,
  dueDate,
  designatedApproverId,
  projectId,
  resourcesNeeded,
  kpiTargetId,
  kpiTargetContribution,
}) {
  const ownerId = targetEmployeeId ? Number(targetEmployeeId) : Number(requesterId);
  const isSelfAssigned = ownerId === Number(requesterId);
  let assignedById;

  if (!isSelfAssigned) {
    const target = await prisma.employee.findUnique({ where: { id: ownerId } });
    if (!target || !target.active) throw new Error("Employee not found");

    const isDirectSupervisor = target.supervisorId === Number(requesterId);
    const hasBroadAssign = (requesterPermissions || []).includes("tasks.assign.any");

    // A project's own leader can assign work to any fellow member of
    // that same project — this is what actually makes "assign a task to
    // a project member" possible, since a project's roster very often
    // isn't the same as the org chart (a project leader isn't
    // necessarily anyone's supervisor).
    let isProjectLeaderAssigningToMember = false;
    if (projectId) {
      const [requesterMembership, targetMembership] = await Promise.all([
        prisma.projectMember.findUnique({
          where: { projectId_employeeId: { projectId: Number(projectId), employeeId: Number(requesterId) } },
        }),
        prisma.projectMember.findUnique({
          where: { projectId_employeeId: { projectId: Number(projectId), employeeId: ownerId } },
        }),
      ]);
      isProjectLeaderAssigningToMember = requesterMembership?.role === "LEADER" && !!targetMembership;
    }

    if (!isDirectSupervisor && !hasBroadAssign && !isProjectLeaderAssigningToMember) {
      throw new Error(
        "You can only assign tasks to your own direct reports, a fellow member of a project you lead, or (with broader assignment rights) anyone"
      );
    }
    assignedById = Number(requesterId);
  }

  // Only the person actually assigning the task (not a self-created task)
  // gets to pre-designate a reviewer — matches item 5's "CEO assigns to an
  // employee and designates any employee to supervise/approve it".
  if (designatedApproverId && !assignedById) {
    throw new Error("Only a task assigned to someone else can have a designated approver");
  }

  if (projectId) {
    const membership = await prisma.projectMember.findUnique({
      where: { projectId_employeeId: { projectId: Number(projectId), employeeId: ownerId } },
    });
    if (!membership) throw new Error("The task owner must be a member of the project before a task can be scoped to it");
  }

  // A task can optionally count toward one of the task owner's own KPI
  // Targets (e.g. a cook's daily meal-prep task counting toward their
  // "1000 meals/month" target). Must belong to the SAME employee this
  // task is for — linking someone's task to a different person's target
  // wouldn't make sense. A contribution amount entered now is only
  // required for a NUMERIC KPI (the default) — it's what accumulates into
  // the target's actualValue on completion. The other task types (see
  // KPI.taskType) derive their contribution at completion time instead,
  // since there's nothing to enter yet: CHECK_IN and REPORT are worked
  // out automatically (taskService.js#applyKpiTargetContribution), and
  // CHECKLIST is answered when the task is actually completed (see
  // completeTask()'s `outcome` param), not when it's assigned.
  if (kpiTargetId) {
    const target = await prisma.target.findUnique({ where: { id: Number(kpiTargetId) }, include: { kpi: true } });
    if (!target) throw new Error("Target not found");
    if (target.employeeId !== ownerId) {
      throw new Error("That target isn't assigned to this employee");
    }
    if (
      (!target.kpi.taskType || target.kpi.taskType === "NUMERIC") &&
      (kpiTargetContribution === undefined || kpiTargetContribution === null)
    ) {
      throw new Error("Enter how much this task contributes toward the target");
    }
  }

  const task = await prisma.task.create({
    data: {
      employeeId: ownerId,
      assignedById,
      designatedApproverId: designatedApproverId ? Number(designatedApproverId) : undefined,
      projectId: projectId ? Number(projectId) : undefined,
      kpiTargetId: kpiTargetId ? Number(kpiTargetId) : undefined,
      kpiTargetContribution:
        kpiTargetId && kpiTargetContribution !== undefined && kpiTargetContribution !== null
          ? Number(kpiTargetContribution)
          : undefined,
      title,
      description,
      resourcesNeeded,
      dueDate: dueDate ? new Date(dueDate) : undefined,
    },
  });

  if (assignedById) {
    await notificationService.notify(ownerId, "New task assigned", `You've been assigned a new task: "${title}"`);
    if (designatedApproverId) {
      await notificationService.notify(
        Number(designatedApproverId),
        "You've been designated as a task approver",
        `You've been designated to supervise/approve the task "${title}".`
      );
    }
  }

  const [owner, assigner, project] = await Promise.all([
    prisma.employee.findUnique({ where: { id: ownerId }, select: { firstName: true, lastName: true } }),
    assignedById
      ? prisma.employee.findUnique({ where: { id: Number(assignedById) }, select: { firstName: true, lastName: true } })
      : null,
    projectId ? prisma.project.findUnique({ where: { id: Number(projectId) }, select: { name: true } }) : null,
  ]);
  const ownerName = owner ? `${owner.firstName} ${owner.lastName}` : "Someone";
  const assignerName = assigner ? `${assigner.firstName} ${assigner.lastName}` : null;

  // Credit whoever actually performed the action — if someone assigned
  // this to another person, say so explicitly rather than silently
  // attributing the action to whoever the task landed on.
  const actorPhrase = assignerName ? `${assignerName} logged a new task to ${ownerName}` : `${ownerName} logged a new task`;

  await noticeService.createSystemNotice({
    title: "New task logged",
    body: project
      ? `${actorPhrase} under the "${project.name}" project: "${title}".`
      : `${actorPhrase}: "${title}".`,
    category: "Task",
  });

  return task;
}

// NOT_STARTED -> IN_PROGRESS. Only the task's own owner can start it.
async function startTask({ taskId, employeeId }) {
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  if (task.employeeId !== Number(employeeId)) {
    throw new Error("You can only start your own tasks");
  }
  if (task.status !== "NOT_STARTED") {
    throw new Error("This task has already been started");
  }

  return prisma.task.update({
    where: { id: task.id },
    data: { status: "IN_PROGRESS" },
  });
}

// Updates the progress percentage while a task is still being worked on —
// only meaningful before submission, since submitTask() locks it to 100%.
// Self-edit only — the task owner can correct title/description/due
// date/etc right up until it's actually been verified or completed.
// Still editable while SUBMITTED (awaiting a decision) — only VERIFIED
// and COMPLETED lock it, since those represent someone else having
// already acted on what was submitted.
async function updateTask({
  taskId,
  actingEmployeeId,
  actingRole,
  title,
  description,
  dueDate,
  resourcesNeeded,
  designatedApproverId,
  projectId,
  kpiTargetId,
  kpiTargetContribution,
}) {
  const existing = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!existing) throw new Error("Task not found");

  const isOwner = existing.employeeId === Number(actingEmployeeId);
  const isAssigner = existing.assignedById === Number(actingEmployeeId);
  const isOversight = OVERSIGHT_ROLES.includes(actingRole);

  if (!isOwner && !isAssigner && !isOversight) {
    throw new Error("You don't have permission to edit this task");
  }
  if (["VERIFIED", "COMPLETED"].includes(existing.status)) {
    throw new Error("This task has already been verified and can no longer be edited");
  }

  if (kpiTargetId !== undefined && kpiTargetId !== null) {
    const target = await prisma.target.findUnique({ where: { id: Number(kpiTargetId) }, include: { kpi: true } });
    if (!target) throw new Error("Target not found");
    if (target.employeeId !== existing.employeeId) {
      throw new Error("That target isn't assigned to this employee");
    }
    if (
      (!target.kpi.taskType || target.kpi.taskType === "NUMERIC") &&
      (kpiTargetContribution === undefined || kpiTargetContribution === null)
    ) {
      throw new Error("Enter how much this task contributes toward the target");
    }
  }

  return prisma.task.update({
    where: { id: existing.id },
    data: {
      title: title !== undefined ? title : undefined,
      description: description !== undefined ? description : undefined,
      dueDate: dueDate !== undefined ? (dueDate ? new Date(dueDate) : null) : undefined,
      resourcesNeeded: resourcesNeeded !== undefined ? resourcesNeeded : undefined,
      designatedApproverId: designatedApproverId !== undefined ? (designatedApproverId ? Number(designatedApproverId) : null) : undefined,
      projectId: projectId !== undefined ? (projectId ? Number(projectId) : null) : undefined,
      kpiTargetId: kpiTargetId !== undefined ? (kpiTargetId ? Number(kpiTargetId) : null) : undefined,
      kpiTargetContribution:
        kpiTargetId !== undefined
          ? kpiTargetId && kpiTargetContribution !== undefined && kpiTargetContribution !== null
            ? Number(kpiTargetContribution)
            : null
          : undefined,
    },
    include: {
      evidence: true,
      approval: {
        include: {
          steps: {
            include: { approver: { select: { id: true, firstName: true, lastName: true } } },
            orderBy: { stepOrder: "asc" },
          },
        },
      },
      updates: { include: { employee: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } },
      assignedBy: { select: { id: true, firstName: true, lastName: true } },
      designatedApprover: { select: { id: true, firstName: true, lastName: true } },
      project: { select: { id: true, name: true } },
      kpiTarget: { include: { kpi: { select: { id: true, name: true, taskType: true } } } },
    },
  });
}

// Deletes a task and its associated evidence, updates, and approval chain
async function deleteTask({ taskId, actingEmployeeId, actingRole }) {
  const existing = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!existing) throw new Error("Task not found");

  const isOwner = existing.employeeId === Number(actingEmployeeId);
  const isAssigner = existing.assignedById === Number(actingEmployeeId);
  const isOversight = OVERSIGHT_ROLES.includes(actingRole);

  if (!isOwner && !isAssigner && !isOversight) {
    throw new Error("You don't have permission to delete this task");
  }

  // Once verified or completed, only high-level oversight roles (CEO, SUPER_ADMIN) can delete
  if (["VERIFIED", "COMPLETED"].includes(existing.status) && !["SUPER_ADMIN", "CEO"].includes(actingRole)) {
    throw new Error("Cannot delete a task that has already been verified or completed");
  }

  return prisma.$transaction(async (tx) => {
    // 1. Delete associated TaskEvidence
    await tx.taskEvidence.deleteMany({ where: { taskId: existing.id } });

    // 2. Delete associated TaskUpdate
    await tx.taskUpdate.deleteMany({ where: { taskId: existing.id } });

    // 3. Delete approval and approval steps if exists
    const approval = await tx.approval.findUnique({ where: { taskId: existing.id } });
    if (approval) {
      await tx.approvalStep.deleteMany({ where: { approvalId: approval.id } });
      await tx.approval.delete({ where: { id: approval.id } });
    }

    // 4. Unlink correspondence if any
    await tx.correspondence.updateMany({
      where: { taskId: existing.id },
      data: { taskId: null },
    });

    // 5. Delete task
    return tx.task.delete({ where: { id: existing.id } });
  });
}

async function updateProgress({ taskId, employeeId, progressPercent }) {
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  if (task.employeeId !== Number(employeeId)) {
    throw new Error("You can only update your own tasks");
  }
  if (!["NOT_STARTED", "IN_PROGRESS"].includes(task.status)) {
    throw new Error("Progress can only be updated before submission");
  }

  return prisma.task.update({
    where: { id: task.id },
    data: {
      progressPercent: Number(progressPercent),
      // Any progress update on a not-yet-started task implicitly starts it.
      status: task.status === "NOT_STARTED" ? "IN_PROGRESS" : task.status,
    },
  });
}

// Before a task linked to a REPORT-type KPI (see KPI.taskType in
// schema.prisma) is allowed to reach COMPLETED, it must have evidence
// attached — otherwise there's nothing for the KPI's roll-up to count.
// Called from completeTask() and updateExecutionProgress() right before
// they'd flip status to COMPLETED, so the requirement is enforced however
// the task gets there.
async function assertKpiTaskTypeRequirements(task, { viaProgressUpdate } = {}) {
  if (!task.kpiTargetId) return;
  const target = await prisma.target.findUnique({ where: { id: task.kpiTargetId }, include: { kpi: true } });
  if (!target) return;
  if (target.kpi.taskType === "REPORT") {
    const evidenceCount = await prisma.taskEvidence.count({ where: { taskId: task.id } });
    if (evidenceCount === 0) {
      throw new Error("This task feeds a report-submission KPI — attach the report/evidence before completing it");
    }
  }
  // CHECKLIST needs a pass/fail answer that only completeTask()'s
  // `outcome` param collects — reject the progress-percentage route
  // up front, before any DB write, rather than let it hit 100% and then
  // fail inside applyKpiTargetContribution with the task already saved
  // as COMPLETED.
  if (viaProgressUpdate && target.kpi.taskType === "CHECKLIST") {
    throw new Error("This is a checklist-linked task — complete it with the Complete (Pass/Fail) action, not a progress percentage");
  }
}

// When a task linked to a KPI Target (see Task.kpiTargetId) reaches
// COMPLETED, its kpiTargetContribution accumulates into that Target's
// actualValue and the score is recomputed with the exact same formula
// kpiService.recordActual() uses (achievement ratio * effective KPI
// weight — see utils/kpiScoring.js, which accounts for both the KRA
// framework's weighting and a LOWER_IS_BETTER KPI's inverted formula) —
// so it doesn't matter whether a target's actual came from a supervisor
// typing it in directly or from a pile of completed tasks adding up to
// it, the math behind the score is identical either way.
//
// Two of the framework's task types (see KPI.taskType) override whatever
// contribution value the task was created with, because it isn't really
// a manual entry for them:
//   - CHECK_IN: derived from whether the task was completed by its due
//     date/time (the check-in cutoff, e.g. "6:00am opening check").
//   - REPORT: always 1 once evidence is attached — completeTask()/
//     updateExecutionProgress() already refuse to reach COMPLETED
//     without it (assertKpiTaskTypeRequirements above).
// CHECKLIST tasks are expected to submit 0 or 1 directly (the frontend's
// pass/fail toggle); NUMERIC tasks submit whatever value they were given.
//
// kpiTargetContributionApplied guards against double-counting: a task can
// reach COMPLETED from more than one code path (completeTask() directly,
// or updateExecutionProgress() hitting 100%), and this makes sure only
// the first one that gets there actually touches the Target.
async function applyKpiTargetContribution(task, { outcome } = {}) {
  if (!task.kpiTargetId || task.kpiTargetContributionApplied) return;

  const target = await prisma.target.findUnique({
    where: { id: task.kpiTargetId },
    include: { kpi: { include: { kra: true } } },
  });
  if (!target) return; // target was deleted after the task was linked — nothing to accumulate into

  const kpi = target.kpi;
  let contribution = task.kpiTargetContribution;

  if (kpi.taskType === "CHECK_IN") {
    contribution = task.dueDate && new Date() <= new Date(task.dueDate) ? 1 : 0;
  } else if (kpi.taskType === "REPORT") {
    contribution = 1;
  } else if (kpi.taskType === "CHECKLIST") {
    // Unlike CHECK_IN/REPORT, this can't be worked out automatically —
    // someone has to say whether the checklist actually passed. Only
    // completeTask() collects this (its optional `outcome` param); a
    // CHECKLIST-linked task reaching COMPLETED any other way (e.g.
    // updateExecutionProgress() hitting 100%) has no way to answer this
    // and is refused rather than guessing.
    if (outcome !== "PASS" && outcome !== "FAIL") {
      throw new Error("Say whether this checklist passed or failed to complete it");
    }
    contribution = outcome === "PASS" ? 1 : 0;
  }

  // Nothing to apply (e.g. a NUMERIC task somehow created without a
  // value — creation validation requires one, but stay defensive rather
  // than write NaN into the target).
  if (contribution === null || contribution === undefined || Number.isNaN(Number(contribution))) return;

  let newActual;
  let newCount = target.contributionCount;
  if (kpi.rollupMethod === "AVERAGE") {
    // Rolling average across every contribution applied so far, rather
    // than a running sum — e.g. daily pass/fail checklist entries (1s and
    // 0s) averaging into a period pass rate instead of piling up past 1.
    newCount = target.contributionCount + 1;
    newActual = ((target.actualValue || 0) * target.contributionCount + Number(contribution)) / newCount;
  } else {
    newActual = (target.actualValue || 0) + Number(contribution);
  }

  const ratio = computeAchievementRatio(kpi, newActual, target.targetValue);
  const score = ratio * effectiveKpiWeight(kpi);
  const breached = kpi.isGating && ratio < 1;
  const wasBreached = target.gateBreached;

  await prisma.$transaction([
    prisma.target.update({
      where: { id: target.id },
      data: {
        actualValue: newActual,
        score,
        contributionCount: newCount,
        gateBreached: breached,
        gateBreachedAt: breached ? new Date() : target.gateBreachedAt,
      },
    }),
    prisma.task.update({ where: { id: task.id }, data: { kpiTargetContributionApplied: true } }),
  ]);

  if (kpi.isGating && kpi.gateType === "ESCALATE" && breached && !wasBreached) {
    await escalateGateBreach({ target, kpi });
  }
}

// Progress tracking AFTER verification — the actual execution phase, once
// a supervisor has signed off that the task is legitimate. Distinct from
// updateProgress() above, which only applies before submission.
async function updateExecutionProgress({ taskId, employeeId, progressPercent }) {
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  if (task.employeeId !== Number(employeeId)) {
    throw new Error("You can only update your own tasks");
  }
  if (!["VERIFIED", "COMPLETED"].includes(task.status)) {
    throw new Error("This task needs to be verified before you can track execution progress");
  }

  const clamped = Math.max(0, Math.min(100, Number(progressPercent)));

  if (clamped >= 100) {
    await assertKpiTaskTypeRequirements(task, { viaProgressUpdate: true });
  }

  const updated = await prisma.task.update({
    where: { id: task.id },
    data: {
      progressPercent: clamped,
      status: clamped >= 100 ? "COMPLETED" : "VERIFIED",
    },
  });

  if (updated.status === "COMPLETED") {
    await applyKpiTargetContribution(updated);
  }

  return updated;
}

// item 2: completing a task moves it straight into the archived Task
// History — it stays fully readable/queryable, just filtered out of the
// active task list by default.
async function completeTask({ taskId, employeeId, outcome }) {
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  if (task.employeeId !== Number(employeeId)) {
    throw new Error("You can only complete your own tasks");
  }
  if (!["VERIFIED", "COMPLETED"].includes(task.status)) {
    throw new Error("This task needs to be verified before it can be marked complete");
  }

  await assertKpiTaskTypeRequirements(task);

  const updated = await prisma.task.update({
    where: { id: task.id },
    data: { progressPercent: 100, status: "COMPLETED", archived: true, archivedAt: new Date() },
  });

  await applyKpiTargetContribution(updated, { outcome });

  return updated;
}

async function addEvidence({ taskId, fileUrl, fileType, actingEmployeeId, actingRole }) {
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  await assertCanUpdateTask(task, actingEmployeeId, actingRole);

  return prisma.taskEvidence.create({
    data: { taskId: Number(taskId), fileUrl, fileType },
  });
}

// Streams an in-memory file buffer (from multer) straight to Cloudinary,
// then records the resulting secure URL against the task.
async function uploadEvidenceFile({ taskId, file, actingEmployeeId, actingRole }) {
  if (!file) throw new Error("No file provided");
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  await assertCanUpdateTask(task, actingEmployeeId, actingRole);

  const result = await uploadBufferToCloudinary(file.buffer, {
    folder: "gtdc-eppms/task-evidence",
    public_id: `task-${taskId}-${Date.now()}`,
    mimetype: file.mimetype,
  });

  return prisma.taskEvidence.create({
    data: {
      taskId: Number(taskId),
      fileUrl: result.secure_url,
      fileType: result.resource_type + "/" + (result.format || "file"),
    },
  });
}

// Uploads multiple files concurrently to Cloudinary and records them against the task
async function uploadMultipleEvidenceFiles({ taskId, files, actingEmployeeId, actingRole }) {
  if (!files || files.length === 0) throw new Error("No files provided");
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  await assertCanUpdateTask(task, actingEmployeeId, actingRole);

  const results = await Promise.all(
    files.map(async (file, idx) => {
      const result = await uploadBufferToCloudinary(file.buffer, {
        folder: "gtdc-eppms/task-evidence",
        public_id: `task-${taskId}-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
        mimetype: file.mimetype,
      });

      return prisma.taskEvidence.create({
        data: {
          taskId: Number(taskId),
          fileUrl: result.secure_url,
          fileType: result.resource_type + "/" + (result.format || "file"),
        },
      });
    })
  );

  return results;
}

// Deletes an attached document/evidence record from a task
async function deleteEvidence({ evidenceId, actingEmployeeId, actingRole }) {
  const evidence = await prisma.taskEvidence.findUnique({
    where: { id: Number(evidenceId) },
    include: { task: true },
  });
  if (!evidence) throw new Error("File not found");
  if (["VERIFIED", "COMPLETED"].includes(evidence.task.status)) {
    throw new Error("This task has already been verified and files can no longer be removed");
  }

  await assertCanUpdateTask(evidence.task, actingEmployeeId, actingRole);

  return prisma.taskEvidence.delete({
    where: { id: Number(evidenceId) },
  });
}

// item 5: if no verifierIds were explicitly passed, default to the task's
// pre-designated approver (set at creation time by whoever assigned it).
//
// Self-created tasks (no assignedById) owned by someone holding
// tasks.self-complete skip the approval chain entirely — there's often
// nobody appropriate to approve the CEO's own personal tasks, and
// forcing one in just to satisfy the workflow doesn't reflect anything
// real. No Approval record gets created at all in that case; the task
// goes straight to VERIFIED, exactly like an approved chain would leave
// it, so every downstream step (execution progress, complete) behaves
// identically either way.
async function submitTask({ taskId, verifierIds, actingEmployeeId, actingPermissions }) {
  const existing = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!existing) throw new Error("Task not found");

  const isSelfCreated = !existing.assignedById;
  const canSelfComplete = isSelfCreated && (actingPermissions || []).includes("tasks.self-complete");

  if (canSelfComplete) {
    const task = await prisma.task.update({
      where: { id: Number(taskId) },
      data: {
        status: "VERIFIED",
        submittedAt: new Date(),
        verifiedAt: new Date(),
        progressPercent: 100,
      },
    });
    return { task, approval: null };
  }

  const resolvedVerifierIds = verifierIds && verifierIds.length
    ? verifierIds
    : existing.designatedApproverId
      ? [existing.designatedApproverId]
      : null;

  if (!resolvedVerifierIds) {
    throw new Error("No verifier specified, and this task has no designated approver — pass verifierIds explicitly.");
  }

  const task = await prisma.task.update({
    where: { id: Number(taskId) },
    data: { status: "SUBMITTED", submittedAt: new Date(), progressPercent: 100 },
  });

  const approval = await createApprovalChain({
    entityType: "TASK",
    taskId: task.id,
    approverIds: resolvedVerifierIds,
  });

  return { task, approval };
}

// item 2: "active" excludes anything archived OR already COMPLETED;
// "history" includes anything archived OR COMPLETED. Deriving from status
// as well as the archived flag (not just the flag alone) means a task
// that reached COMPLETED through an older code path — before this flag
// existed, or before it was wired up everywhere — still shows up in
// History correctly, instead of being permanently invisible because its
// `archived` column was never actually set.
async function getTasksForEmployee(employeeId, { archived } = {}) {
  const id = Number(employeeId);
  if (!employeeId || !Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid employee id provided: "${employeeId}"`);
  }
  const wantArchived = archived === true || archived === "true";
  const wantAll = archived === "all";

  return prisma.task.findMany({
    where: {
      employeeId: id,
      ...(wantAll
        ? {}
        : wantArchived
          ? { OR: [{ archived: true }, { status: "COMPLETED" }] }
          : { archived: false, status: { not: "COMPLETED" } }),
    },
    include: {
      evidence: true,
      approval: {
        include: {
          steps: {
            include: { approver: { select: { id: true, firstName: true, lastName: true } } },
            orderBy: { stepOrder: "asc" },
          },
        },
      },
      updates: { include: { employee: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } },
      assignedBy: { select: { id: true, firstName: true, lastName: true } },
      designatedApprover: { select: { id: true, firstName: true, lastName: true } }, // item 5
      project: { select: { id: true, name: true } }, // items 6/9
      kpiTarget: { include: { kpi: { select: { id: true, name: true, taskType: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
}

// item 1: every task under a project, so fellow members can actually see
// (and, per the new authorization in addUpdate/addEvidence, comment on
// or attach evidence to) a teammate's task — not just their own.
async function getTasksForProject(projectId, actingEmployeeId, actingRole) {
  if (!["CEO", "SUPER_ADMIN", "BOARD_CHAIRMAN"].includes(actingRole)) {
    const membership = await prisma.projectMember.findUnique({
      where: { projectId_employeeId: { projectId: Number(projectId), employeeId: Number(actingEmployeeId) } },
    });
    if (!membership) throw new Error("You're not a member of this project");
  }

  return prisma.task.findMany({
    where: { projectId: Number(projectId) },
    include: {
      employee: { select: { id: true, firstName: true, lastName: true } },
      evidence: true,
      approval: {
        include: {
          steps: {
            include: { approver: { select: { id: true, firstName: true, lastName: true } } },
            orderBy: { stepOrder: "asc" },
          },
        },
      },
      updates: { include: { employee: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } },
      designatedApprover: { select: { id: true, firstName: true, lastName: true } },
      kpiTarget: { include: { kpi: { select: { id: true, name: true, taskType: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
}

// Everything a given person has assigned to others — lets a supervisor or
// CEO track what they've handed out, across everyone they've assigned to.
async function getTasksAssignedBy(assignedById) {
  return prisma.task.findMany({
    where: { assignedById: Number(assignedById) },
    include: {
      employee: { select: { id: true, firstName: true, lastName: true, department: { select: { name: true } } } },
      evidence: true,
      approval: {
        include: {
          steps: {
            include: { approver: { select: { id: true, firstName: true, lastName: true } } },
            orderBy: { stepOrder: "asc" },
          },
        },
      },
      updates: { include: { employee: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } },
      designatedApprover: { select: { id: true, firstName: true, lastName: true } },
      project: { select: { id: true, name: true } },
      kpiTarget: { include: { kpi: { select: { id: true, name: true, taskType: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
}

const OVERSIGHT_ROLES = ["SUPERVISOR", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"];

// item 1: a task's own assignee, anyone with an oversight staff role, OR
// — new — any fellow member of the same Project this task belongs to,
// may add comments/evidence to it. This is what makes a project genuinely
// collaborative: teammates can log progress on shared work, not just the
// one person the task happens to be assigned to.
async function assertCanUpdateTask(task, actingEmployeeId, actingRole) {
  const isOwner = task.employeeId === Number(actingEmployeeId);
  if (isOwner) return;
  const isAssigner = task.assignedById === Number(actingEmployeeId);
  if (isAssigner) return;
  if (OVERSIGHT_ROLES.includes(actingRole)) return;

  if (task.projectId) {
    const membership = await prisma.projectMember.findUnique({
      where: { projectId_employeeId: { projectId: task.projectId, employeeId: Number(actingEmployeeId) } },
    });
    if (membership) return;
  }

  throw new Error("You don't have permission to update this task");
}

// Addable at ANY task status, including after VERIFIED — a task shouldn't
// become a dead end once it's signed off. Allowed for the task's own owner,
// or anyone in an oversight-tier role (e.g. a supervisor leaving a closing
// note after verification).
async function addUpdate({ taskId, actingEmployeeId, actingRole, note }) {
  const task = await prisma.task.findUnique({ where: { id: Number(taskId) } });
  if (!task) throw new Error("Task not found");
  await assertCanUpdateTask(task, actingEmployeeId, actingRole);

  return prisma.taskUpdate.create({
    data: { taskId: task.id, employeeId: Number(actingEmployeeId), note },
    include: { employee: { select: { id: true, firstName: true, lastName: true } } },
  });
}

// Called after actOnStep() resolves a TASK approval — keeps Task.status in
// sync with Approval.status. Without this, a task stays "SUBMITTED" forever
// even after full approval, because Task.status and Approval.status are
// separate fields and nothing else updates the former.
async function syncStatusFromApproval(taskId) {
  const task = await prisma.task.findUnique({
    where: { id: Number(taskId) },
    include: { approval: true },
  });
  if (!task || !task.approval) return task;

  if (task.approval.status === "APPROVED" && task.status !== "VERIFIED") {
    // item 3: once a submitted task is approved, it moves into the archive —
    // it stays visible under Task History, out of the active list.
    return prisma.task.update({
      where: { id: task.id },
      data: { status: "VERIFIED", verifiedAt: new Date(), archived: true, archivedAt: new Date() },
    });
  }
  if (task.approval.status === "REJECTED" && task.status !== "REJECTED") {
    return prisma.task.update({ where: { id: task.id }, data: { status: "REJECTED" } });
  }
  return task;
}

module.exports = {
  createTask,
  updateTask,
  deleteTask,
  startTask,
  updateProgress,
  updateExecutionProgress,
  completeTask,
  addEvidence,
  uploadEvidenceFile,
  uploadMultipleEvidenceFiles,
  deleteEvidence,
  submitTask,
  getTasksForEmployee,
  getTasksForProject,
  getTasksAssignedBy,
  syncStatusFromApproval,
  addUpdate,
};