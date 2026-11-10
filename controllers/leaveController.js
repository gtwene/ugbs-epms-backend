const leaveService = require("../services/leaveService");

async function requestLeave(req, res) {
  try {
    const result = await leaveService.requestLeave({
      employeeId: req.user.id,
      ...req.body,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateLeaveRequest(req, res) {
  try {
    const result = await leaveService.updateLeaveRequest({
      leaveRequestId: req.params.id,
      actingEmployeeId: req.user.id,
      ...req.body,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// multipart upload for proof of evidence (item 8) — call this first, then
// pass the returned evidenceUrl/evidenceType into POST /leave.
async function uploadEvidence(req, res) {
  try {
    const result = await leaveService.uploadEvidence({ file: req.file });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function myLeaveRequests(req, res) {
  try {
    const result = await leaveService.getLeaveRequestsForEmployee(req.user.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 7: CEO-only company-wide visibility across every leave request.
async function allLeaveRequests(req, res) {
  try {
    const result = await leaveService.allLeaveRequestsForCEO();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function myLeaveBalance(req, res) {
  try {
    const result = await leaveService.myLeaveBalance(req.user.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 7: manager/HR forwards the request to the next person instead of
// deciding on it themselves.
async function recommend(req, res) {
  try {
    const result = await leaveService.recommendNext({
      approvalId: req.params.approvalId,
      actingEmployeeId: req.user.id,
      forwardToEmployeeId: req.body.forwardToEmployeeId,
      comment: req.body.comment,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { requestLeave, updateLeaveRequest, uploadEvidence, myLeaveRequests, allLeaveRequests, myLeaveBalance, recommend };