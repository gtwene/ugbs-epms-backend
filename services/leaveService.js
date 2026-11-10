const prisma = require("../config/prisma");
const { createApprovalChain } = require("./approvalService");
const notificationService = require("./notificationService");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");

// Leave types that legally/organizationally require documentary proof
// (item 8) before a request can even be created.
const EVIDENCE_REQUIRED_TYPES = ["SICK", "COMPASSIONATE"];

// item 7: hard cap on how many people can have an approved/pending leave
// request covering the same calendar date. Company-wide by default — see
// spec note; change to a per-department query if that's actually the
// intent (filter employeeId IN <department roster> instead of global).
const MAX_PEOPLE_PER_LEAVE_DATE = 2;

function eachDate(startDate, endDate) {
  const dates = [];
  const cur = new Date(startDate);
  cur.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(0, 0, 0, 0);
  while (cur <= end) {
    dates.push(new Date(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

// Sums approved leave days this calendar year for an employee, so the
// quota check has something to compare against. Counts inclusive day-spans.
async function getUsedLeaveDaysThisYear(employeeId, referenceDate = new Date(), excludeRequestId = null) {
  const yearStart = new Date(referenceDate.getFullYear(), 0, 1);
  const yearEnd = new Date(referenceDate.getFullYear(), 11, 31, 23, 59, 59);

  const whereClause = {
    employeeId: Number(employeeId),
    startDate: { lte: yearEnd },
    endDate: { gte: yearStart },
    approval: { status: "APPROVED" },
  };
  if (excludeRequestId) {
    whereClause.id = { not: Number(excludeRequestId) };
  }

  const approvedRequests = await prisma.leaveRequest.findMany({
    where: whereClause,
  });

  return approvedRequests.reduce((total, lr) => {
    const days = eachDate(lr.startDate, lr.endDate).length;
    return total + days;
  }, 0);
}

// item 7: rejects a request outright if it would put a 3rd (or more)
// *different* employee on the same date, counting only requests that are
// still live (PENDING or already APPROVED) — a REJECTED one doesn't hold a
// slot.
async function assertNoDateConflict(employeeId, startDate, endDate) {
  const requestedDates = eachDate(startDate, endDate);

  const overlapping = await prisma.leaveRequest.findMany({
    where: {
      employeeId: { not: Number(employeeId) },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
      approval: { status: { in: ["PENDING", "APPROVED"] } },
    },
    select: { employeeId: true, startDate: true, endDate: true },
  });

  for (const date of requestedDates) {
    const peopleOnThisDate = new Set(
      overlapping
        .filter((r) => date >= new Date(r.startDate).setHours(0, 0, 0, 0) && date <= new Date(r.endDate).setHours(0, 0, 0, 0))
        .map((r) => r.employeeId)
    );
    if (peopleOnThisDate.size >= MAX_PEOPLE_PER_LEAVE_DATE) {
      throw new Error(
        `Can't submit this request: ${date.toDateString()} already has ${MAX_PEOPLE_PER_LEAVE_DATE} people on leave, the maximum allowed for a single date.`
      );
    }
  }
}

// Builds the automatic escalation chain's FIRST step only (the immediate
// manager). Further steps (HR, Deputy CEO) are appended dynamically via
// recommendNext() below, rather than pre-built — because whether HR or a
// Deputy CEO ever gets involved depends on the manager's decision, not on
// anything known at submission time.
async function resolveFirstApprover(employeeId) {
  const employee = await prisma.employee.findUnique({ where: { id: Number(employeeId) } });
  if (!employee) throw new Error("Employee not found");
  if (!employee.supervisorId) {
    throw new Error("You have no immediate manager on record — ask HR/Super Admin to set your supervisor before requesting leave.");
  }
  return employee.supervisorId;
}

async function notifyCEOs(title, message) {
  const ceos = await prisma.employee.findMany({ where: { role: { name: "CEO" }, active: true } });
  await Promise.all(ceos.map((c) => notificationService.notify(c.id, title, message)));
}

async function notifyHRAndLeadership(title, message) {
  try {
    const recipients = await prisma.employee.findMany({
      where: {
        role: { name: { in: ["HR", "DEPUTY_CEO", "SUPER_ADMIN"] } },
        active: true,
      },
    });
    await Promise.all(recipients.map((c) => notificationService.notify(c.id, title, message, "/leave")));
  } catch (err) {
    console.warn("Failed to notify HR/Leadership:", err);
  }
}

// Self-edit only — locked once fully approved; still editable while
// pending anywhere in the chain, or after a decline (so it can be fixed
// and stay in front of the approver). assertNoDateConflict and
// getUsedLeaveDaysThisYear both already exclude a request like this one
// from their own checks (conflict only ever looks at *other* employees;
// quota only ever counts *approved* requests, and an editable request by
// definition isn't approved yet) — so no special "exclude myself" logic
// is needed here.
async function updateLeaveRequest({ leaveRequestId, actingEmployeeId, type, startDate, endDate, reason, evidenceUrl, evidenceType }) {
  const existing = await prisma.leaveRequest.findUnique({
    where: { id: Number(leaveRequestId) },
    include: { approval: true },
  });
  if (!existing) throw new Error("Leave request not found");
  if (existing.employeeId !== Number(actingEmployeeId)) {
    throw new Error("You can only edit your own leave requests");
  }

  const employee = await prisma.employee.findUnique({
    where: { id: Number(actingEmployeeId) },
    include: { role: true },
  });
  if (!employee) throw new Error("Employee not found");

  const roleName = employee.role?.name || "";
  const isCeo =
    roleName === "CEO" ||
    roleName.toLowerCase().includes("ceo") ||
    roleName.toLowerCase().includes("chief executive") ||
    (employee.position && employee.position.toLowerCase().includes("chief executive"));

  // Check if the leave end date has already passed
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const existingEnd = new Date(existing.endDate);
  existingEnd.setHours(23, 59, 59, 999);
  if (existingEnd < today) {
    throw new Error("This leave period has already passed and can no longer be modified");
  }

  // Regular staff: locked once approved. CEO: can edit upcoming/active leave even if approved.
  if (!isCeo && existing.approval?.status === "APPROVED") {
    throw new Error("This leave request has already been approved and can no longer be edited");
  }

  const newType = type ?? existing.type;
  const newStart = startDate ? new Date(startDate) : existing.startDate;
  const newEnd = endDate ? new Date(endDate) : existing.endDate;
  const newEvidenceUrl = evidenceUrl !== undefined ? evidenceUrl : existing.evidenceUrl;

  if (EVIDENCE_REQUIRED_TYPES.includes(newType) && !newEvidenceUrl) {
    throw new Error(`${newType === "SICK" ? "Sick" : "Compassionate"} leave requires proof of evidence to be uploaded before it can be submitted.`);
  }

  // Only re-run the conflict/quota checks if the dates or type actually changed
  if (startDate !== undefined || endDate !== undefined || type !== undefined) {
    if (!isCeo) {
      await assertNoDateConflict(existing.employeeId, newStart, newEnd);
    }
    const requestedDays = eachDate(newStart, newEnd).length;
    const usedDays = await getUsedLeaveDaysThisYear(existing.employeeId, newStart, existing.id);
    if (newType !== "UNPAID" && usedDays + requestedDays > employee.annualLeaveDays) {
      throw new Error(
        `This request (${requestedDays} day(s)) would exceed your annual leave quota — ${usedDays}/${employee.annualLeaveDays} days already used this year.`
      );
    }
  }

  const updated = await prisma.leaveRequest.update({
    where: { id: existing.id },
    data: {
      type: newType,
      startDate: newStart,
      endDate: newEnd,
      reason: reason !== undefined ? reason : undefined,
      evidenceUrl: evidenceUrl !== undefined ? evidenceUrl : undefined,
      evidenceType: evidenceType !== undefined ? evidenceType : undefined,
    },
  });

  if (isCeo) {
    await notifyHRAndLeadership(
      "CEO Leave Updated",
      `CEO ${employee.firstName} ${employee.lastName} updated scheduled ${newType} leave (${newStart.toISOString().slice(0, 10)} to ${newEnd.toISOString().slice(0, 10)}).`
    );
  }

  return updated;
}

async function requestLeave({ employeeId, type, startDate, endDate, reason, evidenceUrl, evidenceType }) {
  if (EVIDENCE_REQUIRED_TYPES.includes(type) && !evidenceUrl) {
    throw new Error(`${type === "SICK" ? "Sick" : "Compassionate"} leave requires proof of evidence to be uploaded before it can be submitted.`);
  }

  const start = new Date(startDate);
  const end = new Date(endDate);

  const employee = await prisma.employee.findUnique({
    where: { id: Number(employeeId) },
    include: { role: true },
  });
  if (!employee) throw new Error("Employee not found");

  const roleName = employee.role?.name || "";
  const isCeo =
    roleName === "CEO" ||
    roleName.toLowerCase().includes("ceo") ||
    roleName.toLowerCase().includes("chief executive") ||
    (employee.position && employee.position.toLowerCase().includes("chief executive"));

  if (!isCeo) {
    await assertNoDateConflict(employeeId, start, end);
  }

  const requestedDays = eachDate(start, end).length;
  const usedDays = await getUsedLeaveDaysThisYear(employeeId, start);
  if (type !== "UNPAID" && usedDays + requestedDays > employee.annualLeaveDays) {
    throw new Error(
      `This request (${requestedDays} day(s)) would exceed your annual leave quota — ${usedDays}/${employee.annualLeaveDays} days already used this year.`
    );
  }

  if (isCeo) {
    // The CEO does not need approval for leave requests — automatically approved and recorded
    const leaveRequest = await prisma.leaveRequest.create({
      data: {
        employeeId: Number(employeeId),
        type,
        startDate: start,
        endDate: end,
        reason,
        evidenceUrl,
        evidenceType,
      },
    });

    const approval = await prisma.approval.create({
      data: {
        entityType: "LEAVE_REQUEST",
        leaveRequestId: leaveRequest.id,
        status: "APPROVED",
        currentStep: 1,
        steps: {
          create: [
            {
              stepOrder: 1,
              approverId: Number(employeeId),
              status: "APPROVED",
              comment: "Executive leave self-scheduled (approval exempt)",
              actedAt: new Date(),
            },
          ],
        },
      },
      include: { steps: true },
    });

    await notificationService.notify(
      employee.id,
      "Leave Scheduled",
      `Your ${type} leave from ${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)} has been recorded and confirmed.`,
      "/leave"
    );

    await notifyHRAndLeadership(
      "CEO Leave Scheduled",
      `CEO ${employee.firstName} ${employee.lastName} has scheduled ${type} leave (${startDate} to ${endDate}).`
    );

    return { leaveRequest, approval };
  }

  const firstApproverId = await resolveFirstApprover(employeeId);

  const leaveRequest = await prisma.leaveRequest.create({
    data: {
      employeeId: Number(employeeId),
      type,
      startDate: start,
      endDate: end,
      reason,
      evidenceUrl,
      evidenceType,
    },
  });

  const approval = await createApprovalChain({
    entityType: "LEAVE_REQUEST",
    leaveRequestId: leaveRequest.id,
    approverIds: [firstApproverId],
  });

  // CEO always sees every leave request, regardless of where it is in the chain.
  await notifyCEOs(
    "Leave request submitted",
    `${employee.firstName} ${employee.lastName} submitted a ${type} leave request (${startDate} to ${endDate}).`
  );

  return { leaveRequest, approval };
}

async function uploadEvidence({ file }) {
  if (!file) throw new Error("No file provided");
  const result = await uploadBufferToCloudinary(file.buffer, {
    folder: "ugbs-eppms/leave-evidence",
    public_id: `leave-evidence-${Date.now()}`,
    mimetype: file.mimetype,
  });
  return { evidenceUrl: result.secure_url, evidenceType: result.resource_type + "/" + result.format };
}

// item 7: the current step's approver either finalizes the decision
// (handled by the generic approvalController.act -> approvalService.actOnStep,
// unchanged) or, instead of deciding, forwards it up the chain — manager to
// HR, HR to a Deputy CEO. Recommending is functionally distinct from
// approving: it doesn't close the request, it hands the decision to
// someone else and notifies the CEO along the way.
async function recommendNext({ approvalId, actingEmployeeId, forwardToEmployeeId, comment }) {
  const approval = await prisma.approval.findUnique({
    where: { id: Number(approvalId) },
    include: { steps: { orderBy: { stepOrder: "asc" } }, leaveRequest: { include: { employee: true } } },
  });
  if (!approval) throw new Error("Approval not found");
  if (approval.entityType !== "LEAVE_REQUEST") throw new Error("This action only applies to leave request approvals");
  if (approval.status !== "PENDING") throw new Error("This request has already been resolved");

  const currentStep = approval.steps.find((s) => s.stepOrder === approval.currentStep);
  if (!currentStep || currentStep.approverId !== Number(actingEmployeeId)) {
    throw new Error("You are not the approver for the current step");
  }

  const forwardTo = await prisma.employee.findUnique({ where: { id: Number(forwardToEmployeeId) } });
  if (!forwardTo || !forwardTo.active) throw new Error("The employee you're forwarding this to was not found");

  const forwardToWithRole = await prisma.employee.findUnique({
    where: { id: forwardTo.id },
    include: { role: true },
  });
  const isEligible = ["HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"].includes(forwardToWithRole.role?.name);
  if (!isEligible) {
    throw new Error("Leave requests can only be recommended forward to HR, a Deputy CEO, or the CEO");
  }

  await prisma.$transaction([
    prisma.approvalStep.update({
      where: { id: currentStep.id },
      data: { status: "APPROVED", comment: comment || `Recommended to ${forwardToWithRole.firstName} ${forwardToWithRole.lastName}`, actedAt: new Date() },
    }),
    prisma.approvalStep.create({
      data: {
        approvalId: approval.id,
        stepOrder: approval.currentStep + 1,
        approverId: forwardToWithRole.id,
      },
    }),
    prisma.approval.update({
      where: { id: approval.id },
      data: { currentStep: approval.currentStep + 1 },
    }),
  ]);

  await notificationService.notify(
    forwardToWithRole.id,
    "Leave request awaiting your decision",
    `A leave request from ${approval.leaveRequest.employee.firstName} ${approval.leaveRequest.employee.lastName} has been recommended to you.`
  );
  await notifyCEOs(
    "Leave request escalated",
    `${approval.leaveRequest.employee.firstName} ${approval.leaveRequest.employee.lastName}'s leave request was recommended forward to ${forwardToWithRole.firstName} ${forwardToWithRole.lastName}.`
  );

  return prisma.approval.findUnique({ where: { id: approval.id }, include: { steps: true } });
}

async function myLeaveRequests(employeeId) {
  return prisma.leaveRequest.findMany({
    where: { employeeId: Number(employeeId) },
    include: { approval: { include: { steps: { include: { approver: { select: { id: true, firstName: true, lastName: true } } } } } } },
    orderBy: { createdAt: "desc" },
  });
}

// Used to post a system notice once a leave request is fully approved —
// just enough detail for a readable activity-feed entry.
async function getLeaveRequestById(id) {
  return prisma.leaveRequest.findUnique({
    where: { id: Number(id) },
    include: { employee: { select: { firstName: true, lastName: true } } },
  });
}

// item 7: CEO can always see every leave request, at any stage, regardless
// of who's currently holding the ball.
async function allLeaveRequestsForCEO() {
  return prisma.leaveRequest.findMany({
    include: {
      employee: { select: { id: true, firstName: true, lastName: true, staffId: true, department: true } },
      approval: {
        include: {
          steps: { include: { approver: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { stepOrder: "asc" } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function myLeaveBalance(employeeId) {
  const employee = await prisma.employee.findUnique({ where: { id: Number(employeeId) } });
  if (!employee) throw new Error("Employee not found");
  const used = await getUsedLeaveDaysThisYear(employeeId);
  return { annualLeaveDays: employee.annualLeaveDays, usedDays: used, remainingDays: Math.max(0, employee.annualLeaveDays - used) };
}

module.exports = {
  requestLeave,
  updateLeaveRequest,
  uploadEvidence,
  recommendNext,
  myLeaveRequests: (employeeId) => myLeaveRequests(employeeId),
  getLeaveRequestsForEmployee: myLeaveRequests, // backward-compatible alias for existing callers
  allLeaveRequestsForCEO,
  myLeaveBalance,
  getLeaveRequestById,
};