const employeeService = require("../services/employeeService");
const authService = require("../services/authService");

async function nextStaffId(req, res) {
  try {
    const nextId = await authService.generateNextStaffId();
    res.json({ nextStaffId: nextId });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const employees = await employeeService.listEmployees(req.query);
    res.json(employees);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function myTeam(req, res) {
  try {
    const team = await employeeService.getMyTeam(req.user.id);
    res.json(team);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const employee = await employeeService.getEmployeeById(req.params.id);
    res.json(employee);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const employee = await employeeService.updateEmployee(req.params.id, req.body);
    const actorName = req.user?.name || req.user?.firstName || "Admin";
    const actorRole = req.user?.role || "ADMIN";
    const targetName = `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || employee.email;
    req.auditAction = "UPDATE";
    req.auditModule = "EMPLOYEES";
    req.auditEntityId = String(employee.id);
    req.auditDescription = `${actorName} (${actorRole}) updated profile for ${targetName} (Staff ID: ${employee.staffId || "N/A"})`;
    req.auditDetails = {
      target: {
        id: employee.id,
        staffId: employee.staffId,
        name: targetName,
        email: employee.email,
        role: employee.role?.name || employee.role,
      },
      updatedFields: Object.keys(req.body || {}),
    };
    res.json(employee);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 16: archive is the same action as the existing deactivate — this
// alias exists so the route/UI can use "archive" language.
async function archive(req, res) {
  try {
    const employee = await employeeService.archiveEmployee(req.params.id);
    const actorName = req.user?.name || req.user?.firstName || "Admin";
    const actorRole = req.user?.role || "ADMIN";
    const targetName = `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || employee.email;
    req.auditAction = "ARCHIVE";
    req.auditModule = "EMPLOYEES";
    req.auditEntityId = String(employee.id);
    req.auditDescription = `${actorName} (${actorRole}) archived employee account for ${targetName} (Staff ID: ${employee.staffId || "N/A"})`;
    req.auditDetails = {
      target: {
        id: employee.id,
        staffId: employee.staffId,
        name: targetName,
        email: employee.email,
        active: false,
      },
    };
    res.json(employee);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function reactivate(req, res) {
  try {
    const employee = await employeeService.reactivateEmployee(req.params.id);
    const actorName = req.user?.name || req.user?.firstName || "Admin";
    const actorRole = req.user?.role || "ADMIN";
    const targetName = `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || employee.email;
    req.auditAction = "REACTIVATE";
    req.auditModule = "EMPLOYEES";
    req.auditEntityId = String(employee.id);
    req.auditDescription = `${actorName} (${actorRole}) reactivated employee account for ${targetName} (Staff ID: ${employee.staffId || "N/A"})`;
    req.auditDetails = {
      target: {
        id: employee.id,
        staffId: employee.staffId,
        name: targetName,
        email: employee.email,
        active: true,
      },
    };
    res.json(employee);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// item 7: Super Admin sets a specific employee's annual leave quota.
async function setAnnualLeaveDays(req, res) {
  try {
    const employee = await employeeService.setAnnualLeaveDays(req.params.id, req.body.annualLeaveDays);
    const actorName = req.user?.name || req.user?.firstName || "Admin";
    const actorRole = req.user?.role || "ADMIN";
    const targetName = `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || employee.email;
    req.auditAction = "LEAVE_QUOTA_UPDATE";
    req.auditModule = "EMPLOYEES";
    req.auditEntityId = String(employee.id);
    req.auditDescription = `${actorName} (${actorRole}) updated annual leave quota to ${req.body.annualLeaveDays} days for ${targetName} (Staff ID: ${employee.staffId || "N/A"})`;
    req.auditDetails = {
      target: {
        id: employee.id,
        staffId: employee.staffId,
        name: targetName,
        email: employee.email,
        annualLeaveDays: req.body.annualLeaveDays,
      },
    };
    res.json(employee);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function resetPassword(req, res) {
  try {
    const result = await employeeService.resetPassword(req.params.id);
    req.auditAction = "PASSWORD_RESET";
    req.auditModule = "EMPLOYEES";
    req.auditEntityId = String(req.params.id);
    if (result.target) {
      const actorName = req.user?.name || req.user?.firstName || "Admin";
      const actorRole = req.user?.role || "SUPER_ADMIN";
      req.auditDescription = `${actorName} (${actorRole}) triggered password reset for ${result.target.name} (Staff ID: ${result.target.staffId || "N/A"}, Email: ${result.target.email})`;
      req.auditDetails = {
        actionType: "ADMIN_TRIGGERED_PASSWORD_RESET",
        target: result.target,
        deliveryChannels: result.deliveryChannels || ["EMAIL", "SMS"],
      };
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { nextStaffId, list, myTeam, getOne, update, deactivate: archive, archive, reactivate, setAnnualLeaveDays, resetPassword };