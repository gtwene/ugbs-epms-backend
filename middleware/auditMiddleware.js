const auditService = require("../services/auditService");
const jwt = require("jsonwebtoken");

/**
 * Universal audit middleware.
 * Automatically captures mutating HTTP operations (POST, PUT, PATCH, DELETE)
 * across the entire application. Runs in the background without slowing responses.
 */
function auditMiddleware(req, res, next) {
  // Only capture mutations or specific actions (skip pure GET reads to preserve clean audit signals)
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return next();
  }

  // Intercept the response finish event to capture outcome & status code
  res.on("finish", () => {
    // Determine action verb
    let action = "MUTATE";
    if (req.method === "POST") action = "CREATE";
    if (req.method === "PUT" || req.method === "PATCH") action = "UPDATE";
    if (req.method === "DELETE") action = "DELETE";

    // Detect specialized actions from route paths
    const url = req.originalUrl || req.url;
    if (url.includes("/refresh")) action = "REFRESH";
    else if (url.includes("/issue")) action = "ISSUE";
    else if (url.includes("/approve")) action = "APPROVE";
    else if (url.includes("/authorise") || url.includes("/authorize")) action = "AUTHORISE";
    else if (url.includes("/decline") || url.includes("/reject")) action = "REJECT";
    else if (url.includes("/archive")) action = "ARCHIVE";
    else if (url.includes("/reactivate")) action = "REACTIVATE";
    else if (url.includes("/login")) action = "LOGIN";
    else if (url.includes("/logout")) action = "LOGOUT";
    else if (url.includes("/change-password") || url.includes("/reset-password")) action = "PASSWORD_CHANGE";

    // Determine target module
    let module = "SYSTEM";
    if (url.includes("/payslips")) module = "PAYROLL";
    else if (url.includes("/vouchers")) module = "VOUCHERS";
    else if (url.includes("/money-requests")) module = "IMPREST";
    else if (url.includes("/approvals")) module = "APPROVALS";
    else if (url.includes("/tasks")) module = "TASKS";
    else if (url.includes("/leave")) module = "LEAVE";
    else if (url.includes("/attendance")) module = "ATTENDANCE";
    else if (url.includes("/employees")) module = "EMPLOYEES";
    else if (url.includes("/admin/roles")) module = "ROLES_PERMISSIONS";
    else if (url.includes("/board")) module = "BOARD";
    else if (url.includes("/correspondence")) module = "CORRESPONDENCE";
    else if (url.includes("/notices")) module = "NOTICES";
    else if (url.includes("/visitors")) module = "VISITORS";
    else if (url.includes("/documents")) module = "DOCUMENTS";
    else if (url.includes("/auth")) module = "AUTH";

    // Resolve Actor info — check req.user first, then fallback to Bearer token decoding
    let user = req.user;
    if (!user && req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      try {
        const token = req.headers.authorization.split(" ")[1];
        user = jwt.decode(token);
      } catch (e) {
        // ignore decode failure
      }
    }

    const actorId = user?.id || user?.employeeId || user?.boardMemberId || null;
    let actorName = "Guest / Anonymous";
    if (user) {
      const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ");
      actorName = fullName || user.name || (user.email ? `${user.email}` : user.role) || "User";
    } else if (req.body?.email) {
      actorName = req.body.email;
    }

    const actorEmail = user?.email || req.body?.email || null;
    const actorRole = user?.role || (url.includes("/auth") ? "AUTH_CLIENT" : "GUEST");

    // Client context
    const ipAddress = req.headers["x-forwarded-for"] || req.socket?.remoteAddress || req.ip;
    const userAgent = req.headers["user-agent"] || null;

    // Status
    const isSuccess = res.statusCode >= 200 && res.statusCode < 400;
    const status = isSuccess ? "SUCCESS" : "FAILED";

    // Allow custom overrides from controllers if explicitly set
    action = req.auditAction || action;
    module = req.auditModule || module;
    const entityMatch = url.match(/\/([0-9]+)(\/|$)/);
    const entityId = req.auditEntityId || (entityMatch ? entityMatch[1] : null);

    // Narrative description
    let description = req.auditDescription;
    if (!description) {
      if (action === "REFRESH") {
        description = `${actorName} (${actorRole}) refreshed session token (${req.method} ${url}) [Status: ${res.statusCode}]`;
      } else if (action === "LOGIN") {
        description = `${actorName} (${actorRole}) logged into the system (${req.method} ${url}) [Status: ${res.statusCode}]`;
      } else if (action === "LOGOUT") {
        description = `${actorName} (${actorRole}) logged out of the system (${req.method} ${url}) [Status: ${res.statusCode}]`;
      } else if (action === "PASSWORD_CHANGE") {
        description = `${actorName} (${actorRole}) changed account password`;
      } else if (action === "PASSWORD_RESET") {
        description = `${actorName} (${actorRole}) triggered password reset for record #${entityId || "N/A"}`;
      } else if (url.includes("/checkin")) {
        description = `${actorName} (${actorRole}) checked in for daily attendance [Status: ${res.statusCode}]`;
      } else {
        description = `${actorName} (${actorRole}) executed ${action} on ${module} (${req.method} ${url}) [Status: ${res.statusCode}]`;
      }
    }

    // Structured details: prefer rich auditDetails if provided by controller, else req.body
    const details = req.auditDetails || req.body;

    auditService.record({
      actorId,
      actorName,
      actorEmail,
      actorRole,
      ipAddress,
      userAgent,
      action,
      module,
      entityId,
      description,
      details,
      status,
    });
  });

  next();
}

module.exports = { auditMiddleware };
