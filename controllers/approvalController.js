const approvalService = require("../services/approvalService");
const minutesService = require("../services/minutesService");
const taskService = require("../services/taskService");
const noticeService = require("../services/noticeService");
const leaveService = require("../services/leaveService");

function canOverrideApprovals(user) {
  return user.role === "SUPER_ADMIN" || (user.permissions || []).includes("approvals.override");
}

async function pending(req, res) {
  try {
    const result = await approvalService.getPendingApprovals({
      employeeId: req.user.id,
      boardMemberId: req.user.boardMemberId,
      includeAll: canOverrideApprovals(req.user),
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

const BROAD_OVERSIGHT_ROLES = ["HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"];

function hasBroadHistoryAccess(user) {
  return BROAD_OVERSIGHT_ROLES.includes(user.role) || (user.permissions || []).includes("approvals.audit");
}

async function history(req, res) {
  try {
    const { status, entityType, month } = req.query;
    const broadAccess = hasBroadHistoryAccess(req.user);

    const result = await approvalService.getApprovalHistory({
      status,
      entityType,
      month,
      // Broad access (HR-tier and above, or anyone holding approvals.audit
      // — the real delegable "auditor" capability, not tied to a specific
      // role name) sees everything, unscoped. Everyone else sees what
      // they personally approved AND what's about their own requests.
      approverId: broadAccess ? undefined : req.user.id,
      boardApproverId: broadAccess ? undefined : req.user.boardMemberId,
      requesterEmployeeId: broadAccess ? undefined : req.user.id,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function act(req, res) {
  try {
    const { approvalId, decision, comment } = req.body;
    const result = await approvalService.actOnStep({
      approvalId,
      actingEmployeeId: req.user.id,
      actingBoardMemberId: req.user.boardMemberId,
      decision,
      comment,
      actingUser: req.user,
    });

    if (result.minutesId) {
      await minutesService.syncStatusFromApproval(result.minutesId);
    }
    if (result.taskId) {
      await taskService.syncStatusFromApproval(result.taskId);
    }
    if (result.leaveRequestId && result.status === "APPROVED") {
      const leaveRequest = await leaveService.getLeaveRequestById(result.leaveRequestId);
      if (leaveRequest) {
        const name = `${leaveRequest.employee.firstName} ${leaveRequest.employee.lastName}`;
        const start = new Date(leaveRequest.startDate).toLocaleDateString();
        const end = new Date(leaveRequest.endDate).toLocaleDateString();
        await noticeService.createSystemNotice({
          title: "Leave approved",
          body: `${name}'s ${leaveRequest.type.toLowerCase()} leave (${start} – ${end}) has been approved.`,
          category: "Leave",
        });
      }
    }

    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { pending, history, act };