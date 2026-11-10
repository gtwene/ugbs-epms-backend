const jwt = require("jsonwebtoken");

// While an employee has a forced password change pending, every request
// is blocked except these — logging out, refreshing their (still-locked)
// token, and the endpoint that actually lets them set a new password.
const MUST_CHANGE_PASSWORD_ALLOWLIST = ["/auth/change-password", "/auth/logout", "/auth/refresh"];

function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid Authorization header" });
  }

  const token = header.split(" ")[1];
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = payload; // Employee login: { id, role, email, boardMemberId? }
                         // Standalone board login: { boardMemberId, email, principal: "board" }

    if (payload.mustChangePassword && !MUST_CHANGE_PASSWORD_ALLOWLIST.includes(req.originalUrl.split("?")[0])) {
      return res.status(403).json({ error: "You must set a new password before continuing", mustChangePassword: true });
    }

    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }
    next();
  };
}

// Passes for anyone with a boardMemberId in their token — whether that came
// from a standalone board login, or from an Employee login where the
// employee also happens to be linked to a BoardMember profile.
function requireBoardMember(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  if (!req.user.boardMemberId) {
    return res.status(403).json({ error: "Not recognized as a board member" });
  }
  next();
}

// For board read access shared between staff oversight roles and board
// members themselves — e.g. viewing committee structure or meeting details.
// Any board member always passes (they see their own board's info
// regardless of role) — that bypass is unrelated to permissions and stays
// as-is. fallbackRoles preserves exact current access for the listed
// staff roles; permissionKey is what makes this genuinely delegable to any
// OTHER role Super Admin chooses, without touching this route again.
function requireBoardOversight(permissionKey, ...fallbackRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (req.user.boardMemberId) {
      return next();
    }
    if (req.user.role === "SUPER_ADMIN" || fallbackRoles.includes(req.user.role)) {
      return next();
    }
    if ((req.user.permissions || []).includes(permissionKey)) {
      return next();
    }
    return res.status(403).json({ error: "Insufficient permissions" });
  };
}

// Passes for HR-tier roles unconditionally, OR for anyone who is literally
// the target employee's supervisor — regardless of the supervisor's own
// role. Supervision isn't tied to a role tier in this system (a CEO, HR
// person, or plain EMPLOYEE can all supervise someone directly), so
// viewing a direct report's progress shouldn't be either.
// paramName is the route param holding the target employee's id, e.g.
// requireSupervisorOf("employeeId", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN").
function requireSupervisorOf(paramName, ...fallbackRoles) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (fallbackRoles.includes(req.user.role)) {
      return next();
    }

    const targetId = Number(req.params[paramName]);
    if (!targetId || !req.user.id) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }

    try {
      const prisma = require("../config/prisma");
      const target = await prisma.employee.findUnique({
        where: { id: targetId },
        select: { supervisorId: true },
      });
      if (target && target.supervisorId === req.user.id) {
        return next();
      }
    } catch {
      // fall through to the 403 below
    }

    return res.status(403).json({ error: "Insufficient permissions" });
  };
}

// Passes if the caller is SUPER_ADMIN (always, regardless of assigned
// permissions — matches the existing "SUPER_ADMIN sees/does everything"
// convention), OR if their role has actually been granted this specific
// permission key. This is the real enforcement point for Super Admin
// "delegating" a right (e.g. employees.manage) to a role other than its own.
function requirePermission(key) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (req.user.role === "SUPER_ADMIN") {
      return next();
    }
    if ((req.user.permissions || []).includes(key)) {
      return next();
    }
    return res.status(403).json({ error: "Insufficient permissions" });
  };
}

// Combines the two patterns above: passes for the given legacy role names
// (kept for backward compatibility), OR for anyone whose role has actually
// been granted this permission key. Use this on read endpoints that a
// delegated permission-holder needs to reach — otherwise Super Admin could
// grant someone "employees.manage" and they'd be able to create/edit
// employees but never load the list to work with in the first place.
function requireRoleOrPermission(roles, permissionKey) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (req.user.role === "SUPER_ADMIN" || roles.includes(req.user.role)) {
      return next();
    }
    if ((req.user.permissions || []).includes(permissionKey)) {
      return next();
    }
    return res.status(403).json({ error: "Insufficient permissions" });
  };
}

module.exports = {
  authenticate,
  requireRole,
  requireBoardMember,
  requireBoardOversight,
  requireSupervisorOf,
  requirePermission,
  requireRoleOrPermission,
};