const authService = require("../services/authService");

async function register(req, res) {
  try {
    const employee = await authService.register(req.body);
    res.status(201).json(employee);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function login(req, res) {
  try {
    const result = await authService.login(req.body);
    if (result.employee) {
      req.user = {
        id: result.employee.id,
        firstName: result.employee.firstName,
        lastName: result.employee.lastName,
        name: `${result.employee.firstName} ${result.employee.lastName}`.trim(),
        email: result.employee.email,
        role: result.employee.role?.name || result.employee.role,
        boardMemberId: result.boardMemberId,
      };
    }
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
}

async function refresh(req, res) {
  try {
    const result = await authService.refresh(req.body);
    if (result.user) {
      req.user = result.user;
    }
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
}

async function logout(req, res) {
  try {
    const result = await authService.logout(req.body);
    if (result.user) {
      req.user = result.user;
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function changePassword(req, res) {
  try {
    const result = await authService.changePasswordForActingUser(req.user, req.body.currentPassword, req.body.newPassword);
    const actorName = req.user?.name || req.user?.firstName || "User";
    const actorRole = req.user?.role || "USER";
    req.auditAction = "PASSWORD_CHANGE";
    req.auditModule = "AUTH";
    req.auditDescription = `${actorName} (${actorRole}) successfully changed their account password`;
    req.auditDetails = {
      actionType: "SELF_SERVICE_PASSWORD_CHANGE",
      actorId: req.user?.id || req.user?.boardMemberId,
      actorEmail: req.user?.email,
      changeType: req.user?.mustChangePassword ? "MANDATORY_FIRST_LOGIN" : "VOLUNTARY",
    };
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { register, login, refresh, logout, changePassword };