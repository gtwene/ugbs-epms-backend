const prisma = require("../config/prisma");
const notificationService = require("./notificationService");

// Sends the "approval needed" notification to whichever principal type a
// step's approver is — an Employee or a standalone BoardMember.
async function notifyApprover(step, entityType) {
  const message = `A ${entityType.replace("_", " ").toLowerCase()} is waiting on your approval.`;
  if (step.approverId) {
    await notificationService.notify(step.approverId, "Approval needed", message);
  } else if (step.boardApproverId) {
    await notificationService.notifyBoardMember(step.boardApproverId, "Approval needed", message);
  }
}

/**
 * Creates an approval chain for any entity (leave request, task, KPI sign-off,
 * board minutes). Pass EITHER:
 *   - approverIds: a plain ordered array of Employee IDs (existing behavior,
 *     used by leave/task chains), or
 *   - approverSteps: an ordered array of { employeeId } | { boardMemberId }
 *     objects, for chains that may include external board members (minutes).
 */
async function createApprovalChain({ entityType, leaveRequestId, taskId, minutesId, approverIds, approverSteps }) {
  const stepsData = approverSteps
    ? approverSteps.map((s, index) => ({
        stepOrder: index + 1,
        approverId: s.employeeId ? Number(s.employeeId) : undefined,
        boardApproverId: s.boardMemberId ? Number(s.boardMemberId) : undefined,
      }))
    : approverIds.map((id, index) => ({ stepOrder: index + 1, approverId: Number(id) }));

  const approval = await prisma.approval.create({
    data: {
      entityType,
      leaveRequestId: leaveRequestId ? Number(leaveRequestId) : undefined,
      taskId: taskId ? Number(taskId) : undefined,
      minutesId: minutesId ? Number(minutesId) : undefined,
      steps: { create: stepsData },
    },
    include: { steps: true },
  });

  const firstStep = approval.steps.find((s) => s.stepOrder === 1);
  if (firstStep) {
    await notifyApprover(firstStep, entityType);
  }

  return approval;
}

// Looks up whichever entity this approval is attached to, and returns the
// employeeId of the person who originally submitted it (the one to notify
// on final approval/rejection). Minutes have no single "requester" in the
// same sense, so this returns null for those — approvers are notified per
// step instead.
async function getRequesterId(approval) {
  if (approval.leaveRequestId) {
    const leave = await prisma.leaveRequest.findUnique({ where: { id: approval.leaveRequestId } });
    return leave?.employeeId;
  }
  if (approval.taskId) {
    const task = await prisma.task.findUnique({ where: { id: approval.taskId } });
    return task?.employeeId;
  }
  return null;
}

/**
 * Acts on the current step of an approval chain. Pass whichever of
 * actingEmployeeId / actingBoardMemberId applies to the caller — only one
 * will match the current step's approver field, and that's how we verify
 * they're actually allowed to act on it.
 */
async function actOnStep({ approvalId, actingEmployeeId, actingBoardMemberId, decision, comment, actingUser }) {
  const approval = await prisma.approval.findUnique({
    where: { id: Number(approvalId) },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });
  if (!approval) throw new Error("Approval not found");

  const currentStep = approval.steps.find((s) => s.stepOrder === approval.currentStep);
  if (!currentStep) throw new Error("No pending step found");

  const matchesEmployee = actingEmployeeId && currentStep.approverId === Number(actingEmployeeId);
  const matchesBoardMember = actingBoardMemberId && currentStep.boardApproverId === Number(actingBoardMemberId);

  // Not the assigned approver — but someone with override rights (e.g.
  // the CEO) can still step in if the actual approver hasn't actioned
  // it. This never rewrites who the step was originally assigned to —
  // it just separately records who actually made the call, so the
  // audit trail stays honest either way.
  let isOverride = false;
  if (!matchesEmployee && !matchesBoardMember) {
    const canOverride =
      actingUser &&
      (actingUser.role === "SUPER_ADMIN" || (actingUser.permissions || []).includes("approvals.override"));
    if (!canOverride || !actingEmployeeId) {
      throw new Error("You are not the approver for the current step");
    }
    isOverride = true;
  }

  await prisma.approvalStep.update({
    where: { id: currentStep.id },
    data: {
      status: decision,
      comment: isOverride ? `[Approved via override] ${comment || ""}`.trim() : comment,
      actedAt: new Date(),
      overriddenById: isOverride ? Number(actingEmployeeId) : undefined,
    },
  });

  const requesterId = await getRequesterId(approval);

  if (decision === "REJECTED") {
    const updated = await prisma.approval.update({
      where: { id: approval.id },
      data: { status: "REJECTED" },
    });
    if (requesterId) {
      await notificationService.notify(requesterId, "Request rejected", comment || "Your request was rejected.");
    }
    return updated;
  }

  const isLastStep = approval.currentStep === approval.steps.length;

  if (isLastStep) {
    const updated = await prisma.approval.update({
      where: { id: approval.id },
      data: { status: "APPROVED" },
    });
    if (requesterId) {
      await notificationService.notify(requesterId, "Request approved", "Your request has been fully approved.");
    }
    return updated;
  }

  const updated = await prisma.approval.update({
    where: { id: approval.id },
    data: { currentStep: approval.currentStep + 1 },
  });

  const nextStep = approval.steps.find((s) => s.stepOrder === approval.currentStep + 1);
  if (nextStep) {
    await notifyApprover(nextStep, approval.entityType);
  }

  return updated;
}

// Everything currently awaiting a decision from this approver — i.e. their
// step is PENDING, it's actually their turn (stepOrder matches the approval's
// currentStep), and the overall approval hasn't already been resolved.
// Pass employeeId and/or boardMemberId — whichever the caller has.
// includeAll: for someone with override rights (approvals.override, or
// SUPER_ADMIN) — shows every currently-pending step company-wide,
// regardless of who it's actually assigned to, so they can see what's
// stuck and step in. The assigned approver is still included on each
// step so the UI can make clear whose turn it actually is.
async function getPendingApprovals({ employeeId, boardMemberId, includeAll }) {
  const employeeSelect = { id: true, firstName: true, lastName: true, staffId: true, email: true };
  const boardMemberSelect = { id: true, firstName: true, lastName: true, email: true, title: true };

  const where = includeAll
    ? { status: "PENDING", approval: { status: "PENDING" } }
    : {
        status: "PENDING",
        approval: { status: "PENDING" },
        OR: [
          employeeId ? { approverId: Number(employeeId) } : undefined,
          boardMemberId ? { boardApproverId: Number(boardMemberId) } : undefined,
        ].filter(Boolean),
      };

  const steps = await prisma.approvalStep.findMany({
    where,
    include: {
      approver: { select: employeeSelect },
      boardApprover: { select: boardMemberSelect },
      approval: {
        include: {
          leaveRequest: { include: { employee: { select: employeeSelect } } },
          task: { include: { employee: { select: employeeSelect }, evidence: true } },
          minutes: { include: { boardMeeting: true } },
          steps: true,
        },
      },
    },
    orderBy: { id: "asc" },
  });

  return steps.filter((s) => s.stepOrder === s.approval.currentStep);
}

// Full audit trail — every approval that's already been resolved (approved
// or rejected), with the requester and every step's approver + timestamp.
// HR/Deputy CEO/CEO/Super Admin (or anyone with approvals.audit) get the
// unrestricted company-wide view (approverId/boardApproverId/
// requesterEmployeeId all left undefined). Everyone else sees two things
// OR'd together: approvals they personally acted on (as an approver), and
// approvals about their own leave/task requests — a regular employee
// couldn't see their own resolved leave request here before, only items
// they'd approved for someone else.
async function getApprovalHistory({ status, entityType, approverId, boardApproverId, requesterEmployeeId, month } = {}) {
  const employeeSelect = { id: true, firstName: true, lastName: true, staffId: true, email: true };
  const boardMemberSelect = { id: true, firstName: true, lastName: true, email: true, title: true };

  const where = {
    status: status ? status : { in: ["APPROVED", "REJECTED"] },
  };
  if (entityType) where.entityType = entityType;

  // month is "YYYY-MM" — filtered on updatedAt (when it was actually
  // decided), matching the list's own sort order below.
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [year, monthIndex] = month.split("-").map(Number);
    const start = new Date(year, monthIndex - 1, 1);
    const end = new Date(year, monthIndex, 1);
    where.updatedAt = { gte: start, lt: end };
  }

  const scopeConditions = [];
  if (approverId || boardApproverId) {
    scopeConditions.push({
      steps: {
        some: {
          OR: [
            approverId ? { approverId: Number(approverId) } : undefined,
            boardApproverId ? { boardApproverId: Number(boardApproverId) } : undefined,
          ].filter(Boolean),
        },
      },
    });
  }
  if (requesterEmployeeId) {
    scopeConditions.push({ leaveRequest: { employeeId: Number(requesterEmployeeId) } });
    scopeConditions.push({ task: { employeeId: Number(requesterEmployeeId) } });
  }
  if (scopeConditions.length > 0) {
    where.OR = scopeConditions;
  }

  return prisma.approval.findMany({
    where,
    include: {
      leaveRequest: { include: { employee: { select: employeeSelect } } },
      task: { include: { employee: { select: employeeSelect }, evidence: true } },
      minutes: { include: { boardMeeting: true } },
      steps: {
        include: {
          approver: { select: employeeSelect },
          boardApprover: { select: boardMemberSelect },
          overriddenBy: { select: employeeSelect }, // real audit detail — who actually acted, if different from who it was assigned to
        },
        orderBy: { stepOrder: "asc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
}

module.exports = { createApprovalChain, actOnStep, getPendingApprovals, getApprovalHistory };