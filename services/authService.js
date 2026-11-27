const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const prisma = require("../config/prisma");
const mfaService = require("./mfaService");
const { sendEmail } = require("../config/mailer");
const { sendSms }   = require("../config/sms");

// Kept short deliberately: a role or permission change (by Super Admin,
// or a committee/board role assignment) is baked into this token at
// sign-in time and won't reflect anywhere until it's re-issued. 15
// minutes bounds how long someone can be running on stale
// role/permission claims without needing to log out and back in.
// Combined with revokeRefreshTokensFor*() below (called whenever a
// role/permission actually changes), the very next refresh attempt after
// a change either picks up the new claims or forces a real re-login.
const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// The actual list of permission keys a role grants — this is what makes
// Super Admin's "delegate this specific right" model real: a role only
// bypasses a requirePermission() check if that key is actually in this
// list (SUPER_ADMIN itself is special-cased to bypass everything, in the
// middleware, not here).
async function getPermissionKeysForRole(roleId) {
  if (!roleId) return [];
  const rolePermissions = await prisma.rolePermission.findMany({
    where: { roleId },
    include: { permission: true },
  });
  return rolePermissions.map((rp) => rp.permission.key);
}

// employee login token — role is now backed by the dynamic Role table, but
// the token still carries it as a plain string name (e.g. "CEO") so every
// existing requireRole("HR", "CEO", ...) check keeps working unchanged.
// permissions is the resolved list of keys this employee's role actually
// grants — this is what requirePermission() checks against.
// includes boardMemberId only when this employee is ALSO linked to a
// BoardMember profile (e.g. the CEO sitting on the board).
function signEmployeeAccessToken(employee, boardMemberId, permissions) {
  const firstName = employee.firstName || "";
  const lastName = employee.lastName || "";
  const fullName = `${firstName} ${lastName}`.trim();
  const effectivePermissions = [...(permissions || [])];
  if (employee.canOrganizeMeetings && !effectivePermissions.includes("staff.meetings.manage")) {
    effectivePermissions.push("staff.meetings.manage");
  }
  return jwt.sign(
    {
      id: employee.id,
      firstName,
      lastName,
      name: fullName,
      role: employee.role?.name || employee.role, // employee.role is the included Role relation object
      permissions: effectivePermissions,
      canOrganizeMeetings: !!employee.canOrganizeMeetings,
      email: employee.email,
      boardMemberId: boardMemberId || undefined,
      mustChangePassword: !!employee.mustChangePassword,
    },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRY }
  );
}

// standalone board member login token. Embeds a role name + permissions too
// now, IF this board member has been given a real Role (e.g.
// "BOARD_CHAIRMAN") — that's what lets a purely-board person (no Employee
// account) pass existing requireRole()/requirePermission() checks, not just
// requireBoardMember()/requireBoardOversight().
function signBoardAccessToken(boardMember, permissions) {
  return jwt.sign(
    {
      boardMemberId: boardMember.id,
      firstName: boardMember.name || "",
      lastName: "",
      name: boardMember.name || "",
      email: boardMember.email,
      principal: "board",
      role: boardMember.role?.name || undefined,
      permissions: permissions || [],
      mustChangePassword: !!boardMember.mustChangePassword,
    },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRY }
  );
}

// Generic refresh token issuance — tied to whichever principal type is
// signing in (Employee, BoardMember, or both when linked).
async function issueRefreshToken({ employeeId, boardMemberId }) {
  const rawToken = crypto.randomBytes(40).toString("hex");
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await prisma.refreshToken.create({
    data: {
      employeeId: employeeId || undefined,
      boardMemberId: boardMemberId || undefined,
      tokenHash: hashToken(rawToken),
      expiresAt,
    },
  });

  return rawToken;
}

// role: a role NAME string (e.g. "EMPLOYEE") — must already exist in the
// Role table. Roles are no longer hardcoded; Super Admin creates them via
// the /admin/roles endpoints, so registration now looks one up by name
// instead of assuming it's valid.
// A random, readable 4-character temporary password (e.g. "4829")
// sent via email/SMS for first-time login.
function generateTempPassword() {
  return crypto.randomInt(1000, 10000).toString();
}

/**
 * Computes the next sequential Staff ID in `UGBS-000` format (e.g. UGBS-001).
 */
async function generateNextStaffId(client = prisma) {
  const existing = await client.employee.findMany({
    where: { staffId: { startsWith: "UGBS-" } },
    select: { staffId: true },
  });

  let maxNum = 0;
  for (const row of existing) {
    const match = /^UGBS-(\d+)$/i.exec((row.staffId || "").trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxNum) maxNum = n;
    }
  }

  return `UGBS-${String(maxNum + 1).padStart(3, "0")}`;
}

function welcomeEmailHtml({ firstName, staffId, email, tempPassword, loginUrl }) {
  return `
    <p>Hi ${firstName},</p>
    <p>An account has been created for you on the UGBS Enterprise Performance and Productivity Management System (EPPMS).</p>
    <table cellpadding="6" style="border-collapse:collapse;margin:12px 0;">
      <tr><td><strong>Staff ID</strong></td><td>${staffId}</td></tr>
      <tr><td><strong>Email</strong></td><td>${email}</td></tr>
      <tr><td><strong>Temporary password</strong></td><td><code>${tempPassword}</code></td></tr>
    </table>
    <p>Sign in at <a href="${loginUrl}">${loginUrl}</a> with the details above. You'll be asked to
    set your own password before you can do anything else — the temporary one above only works once.</p>
    <p>If you weren't expecting this, please contact your HR administrator.</p>
  `;
}

// Super Admin no longer picks a password for a new employee — the system
// generates a secure temporary one, emails it to them, and forces them to
// set their own before they can use the account for anything.
// Staff ID is auto-generated in UGBS-000 sequential format if omitted.
async function register({ staffId, firstName, lastName, email, role, departmentId, supervisorId, position }) {
  const existing = await prisma.employee.findUnique({ where: { email } });
  if (existing) {
    throw new Error("An employee with this email already exists");
  }

  const roleRecord = await prisma.role.findUnique({ where: { name: role || "EMPLOYEE" } });
  if (!roleRecord) {
    throw new Error(`Role "${role || "EMPLOYEE"}" doesn't exist yet — ask Super Admin to create it first`);
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const explicitStaffId = typeof staffId === "string" ? staffId.trim() : "";

  let employee = null;
  let assignedStaffId = explicitStaffId;
  const maxAttempts = explicitStaffId ? 1 : 5;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (!explicitStaffId) {
      assignedStaffId = await generateNextStaffId();
    }
    try {
      employee = await prisma.employee.create({
        data: {
          staffId: assignedStaffId,
          firstName,
          lastName,
          email,
          passwordHash,
          mustChangePassword: true,
          roleId: roleRecord.id,
          departmentId,
          supervisorId,
          position,
        },
        include: { role: true },
      });
      break;
    } catch (err) {
      const target = err?.meta?.target;
      const isStaffIdConflict =
        err?.code === "P2002" &&
        (Array.isArray(target) ? target.includes("staffId") : String(target || "").includes("staffId"));
      if (isStaffIdConflict && !explicitStaffId && attempt < maxAttempts - 1) {
        continue;
      }
      throw err;
    }
  }

  const loginUrl = process.env.FRONTEND_LOGIN_URL || "https://ugbs-eppms.example.com/login";

  // ── Email (fire-and-forget) ───────────────────────────────────────────────
  // Uses Mailtrap HTTP API (HTTPS/443) — not SMTP — so it works on Render.
  sendEmail({
    to: email,
    subject: "Your UGBS EPPMS account",
    text: `Hi ${firstName},\n\nYour EPPMS account has been created.\n\nStaff ID: ${assignedStaffId}\nEmail: ${email}\nTemporary password: ${tempPassword}\n\nSign in at ${loginUrl}. You'll be asked to set your own password before you can do anything else.`,
    html: welcomeEmailHtml({ firstName, staffId: assignedStaffId, email, tempPassword, loginUrl }),
  }).catch((err) => console.error("Failed to send welcome email:", err.message));

  // ── SMS (fire-and-forget) ─────────────────────────────────────────────────
  // Skips silently if MNOTIFY_API_KEY is not yet configured.
  sendSms({
    to:  employee.phone,
    msg: `UGBS EPPMS: Hi ${firstName}, your account has been created. Staff ID: ${assignedStaffId}, Temp password: ${tempPassword}. Login: ${loginUrl}`,
  }).catch((err) => console.error("Failed to send welcome SMS:", err.message));


  return sanitize(employee);
}

async function login({ email, password }) {
  const employee = await prisma.employee.findUnique({ where: { email }, include: { role: true } });
  if (!employee || !employee.active) {
    throw new Error("Invalid credentials");
  }

  const match = await bcrypt.compare(password, employee.passwordHash);
  if (!match) {
    throw new Error("Invalid credentials");
  }

  // Check whether this employee is also a board member — if so, their
  // session carries both identities and they see board features too.
  const boardMember = await prisma.boardMember.findUnique({ where: { employeeId: employee.id } });
  const boardMemberId = boardMember?.id;

  const permissions = await getPermissionKeysForRole(employee.roleId);
  const accessToken = signEmployeeAccessToken(employee, boardMemberId, permissions);
  const refreshToken = await issueRefreshToken({ employeeId: employee.id, boardMemberId });

  return {
    accessToken,
    refreshToken,
    employee: { ...sanitize(employee), permissions },
    boardMemberId: boardMemberId || null,
    mustChangePassword: !!employee.mustChangePassword,
  };
}

// Standalone board member login — for external directors with no Employee
// account. If a board member only ever logs in through their linked
// Employee account, they never call this; this is exclusively for board
// members whose passwordHash was set directly (no employeeId link).
async function boardLogin({ email, password, mfaToken }) {
  const boardMember = await prisma.boardMember.findUnique({ where: { email }, include: { role: true } });
  if (!boardMember || !boardMember.active || !boardMember.passwordHash) {
    throw new Error("Invalid credentials");
  }

  const match = await bcrypt.compare(password, boardMember.passwordHash);
  if (!match) {
    throw new Error("Invalid credentials");
  }

  if (boardMember.mfaEnabled) {
    if (!mfaToken) {
      // Signal to the client that this account needs a second step, without
      // fully authenticating yet.
      const err = new Error("MFA code required");
      err.mfaRequired = true;
      throw err;
    }
    const validCode = mfaService.verifyToken({ secret: boardMember.mfaSecret, token: mfaToken });
    if (!validCode) {
      throw new Error("Invalid MFA code");
    }
  }

  const permissions = await getPermissionKeysForRole(boardMember.roleId);
  const accessToken = signBoardAccessToken(boardMember, permissions);
  const refreshToken = await issueRefreshToken({ boardMemberId: boardMember.id });

  const { passwordHash, roleId, ...safeBoardMember } = boardMember;
  return {
    accessToken,
    refreshToken,
    boardMember: { ...safeBoardMember, role: boardMember.role?.name || null, permissions },
    mustChangePassword: !!boardMember.mustChangePassword,
  };
}

// Validates a refresh token, revokes it, and issues a fresh pair (rotation —
// old refresh token can't be reused even if it leaks after this point).
// Works for either principal type, based on whichever field the stored
// record actually has set. Re-fetches permissions fresh each time, so a
// permission grant/revoke by Super Admin takes effect on next refresh
// without requiring a full re-login.
async function refresh({ refreshToken }) {
  const tokenHash = hashToken(refreshToken);
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      employee: { include: { role: true } },
      boardMember: { include: { role: true } },
    },
  });

  if (!record || record.revoked || record.expiresAt < new Date()) {
    throw new Error("Invalid or expired refresh token");
  }

  await prisma.refreshToken.update({ where: { id: record.id }, data: { revoked: true } });

  if (record.employee) {
    const employee = record.employee;
    if (!employee.active) {
      throw new Error("Invalid or expired refresh token");
    }
    const boardMember = await prisma.boardMember.findUnique({ where: { employeeId: employee.id } });
    const boardMemberId = boardMember?.id;

    const permissions = await getPermissionKeysForRole(employee.roleId);
    const accessToken = signEmployeeAccessToken(employee, boardMemberId, permissions);
    const newRefreshToken = await issueRefreshToken({ employeeId: employee.id, boardMemberId });
    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: {
        id: employee.id,
        firstName: employee.firstName,
        lastName: employee.lastName,
        name: `${employee.firstName} ${employee.lastName}`.trim(),
        email: employee.email,
        role: employee.role?.name || employee.role,
        boardMemberId,
      },
    };
  }

  // Standalone board member principal
  if (record.boardMember) {
    const boardMember = record.boardMember;
    if (!boardMember.active) {
      throw new Error("Invalid or expired refresh token");
    }

    const permissions = await getPermissionKeysForRole(boardMember.roleId);
    const accessToken = signBoardAccessToken(boardMember, permissions);
    const newRefreshToken = await issueRefreshToken({ boardMemberId: boardMember.id });
    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: {
        id: boardMember.id,
        boardMemberId: boardMember.id,
        firstName: boardMember.name,
        lastName: "",
        name: boardMember.name,
        email: boardMember.email,
        role: boardMember.role?.name || "BOARD_MEMBER",
      },
    };
  }

  throw new Error("Invalid or expired refresh token");
}

async function logout({ refreshToken }) {
  const tokenHash = hashToken(refreshToken);
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      employee: { include: { role: true } },
      boardMember: { include: { role: true } },
    },
  });
  if (!record) return { loggedOut: true }; // already gone, treat as success

  await prisma.refreshToken.update({ where: { id: record.id }, data: { revoked: true } });

  let user = null;
  if (record.employee) {
    user = {
      id: record.employee.id,
      firstName: record.employee.firstName,
      lastName: record.employee.lastName,
      name: `${record.employee.firstName} ${record.employee.lastName}`.trim(),
      email: record.employee.email,
      role: record.employee.role?.name || record.employee.role,
    };
  } else if (record.boardMember) {
    user = {
      id: record.boardMember.id,
      boardMemberId: record.boardMember.id,
      name: record.boardMember.name,
      email: record.boardMember.email,
      role: record.boardMember.role?.name || "BOARD_MEMBER",
    };
  }

  return { loggedOut: true, user };
}

// Self-service password change — used both for the mandatory first-login
// change (mustChangePassword) and for anyone changing their password
// voluntarily afterward. Re-issues a fresh token pair immediately so a
// first-time user doesn't have to log out and back in just to get an
// unlocked session once they've set their own password.
async function changePassword({ employeeId, currentPassword, newPassword }) {
  const employee = await prisma.employee.findUnique({ where: { id: Number(employeeId) }, include: { role: true } });
  if (!employee) throw new Error("Employee not found");

  const match = await bcrypt.compare(currentPassword, employee.passwordHash);
  if (!match) throw new Error("Current password is incorrect");
  if (newPassword.length < 8) throw new Error("New password must be at least 8 characters");

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const updated = await prisma.employee.update({
    where: { id: employee.id },
    data: { passwordHash, mustChangePassword: false },
    include: { role: true },
  });

  await revokeRefreshTokensForEmployee(employee.id); // old sessions carried the stale mustChangePassword claim

  const boardMember = await prisma.boardMember.findUnique({ where: { employeeId: employee.id } });
  const boardMemberId = boardMember?.id;
  const permissions = await getPermissionKeysForRole(updated.roleId);
  const accessToken = signEmployeeAccessToken(updated, boardMemberId, permissions);
  const newRefreshToken = await issueRefreshToken({ employeeId: updated.id, boardMemberId });

  return { accessToken, refreshToken: newRefreshToken, employee: { ...sanitize(updated), permissions } };
}

// Same idea as changePassword above, but for a standalone board member
// (no linked Employee account, so their password lives on BoardMember
// instead) — used both for their mandatory first-login change and any
// voluntary change afterward.
async function changeBoardMemberPassword({ boardMemberId, currentPassword, newPassword }) {
  const boardMember = await prisma.boardMember.findUnique({ where: { id: Number(boardMemberId) }, include: { role: true } });
  if (!boardMember || !boardMember.passwordHash) throw new Error("Board member not found");

  const match = await bcrypt.compare(currentPassword, boardMember.passwordHash);
  if (!match) throw new Error("Current password is incorrect");
  if (newPassword.length < 8) throw new Error("New password must be at least 8 characters");

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const updated = await prisma.boardMember.update({
    where: { id: boardMember.id },
    data: { passwordHash, mustChangePassword: false },
    include: { role: true },
  });

  await revokeRefreshTokensForBoardMember(boardMember.id);

  const permissions = await getPermissionKeysForRole(updated.roleId);
  const accessToken = signBoardAccessToken(updated, permissions);
  const newRefreshToken = await issueRefreshToken({ boardMemberId: updated.id });

  const { passwordHash: _ph, roleId: _rid, ...safeBoardMember } = updated;
  return {
    accessToken,
    refreshToken: newRefreshToken,
    boardMember: { ...safeBoardMember, role: updated.role?.name || null, permissions },
  };
}

// Dispatches to whichever of the two above actually applies, based on
// the decoded token — lets the controller stay principal-agnostic and
// just forward req.user as-is.
async function changePasswordForActingUser(actingUser, currentPassword, newPassword) {
  if (actingUser.id) {
    return changePassword({ employeeId: actingUser.id, currentPassword, newPassword });
  }
  if (actingUser.boardMemberId) {
    return changeBoardMemberPassword({ boardMemberId: actingUser.boardMemberId, currentPassword, newPassword });
  }
  throw new Error("Couldn't determine which account to change the password for");
}

// Called whenever someone's role changes, or a role they hold gets its
// permissions edited. Revokes their outstanding refresh tokens so their
// CURRENT access token still works until it naturally expires (within
// ACCESS_TOKEN_EXPIRY), but the refresh attempt after that fails —
// forcing an actual re-login rather than a silent, automatic pickup of
// the new claims. Combined with the short token lifetime, this bounds
// "assigned a role but it's not taking effect" to a few minutes instead
// of up to an hour, and makes the fix (log out, log back in) reliable
// immediately if someone doesn't want to wait.
async function revokeRefreshTokensForEmployee(employeeId) {
  await prisma.refreshToken.updateMany({
    where: { employeeId: Number(employeeId), revoked: false },
    data: { revoked: true },
  });
}

async function revokeRefreshTokensForBoardMember(boardMemberId) {
  await prisma.refreshToken.updateMany({
    where: { boardMemberId: Number(boardMemberId), revoked: false },
    data: { revoked: true },
  });
}

// A role's permission set changed — every current holder (staff and
// standalone board members alike) needs the same treatment.
async function revokeRefreshTokensForRoleHolders(roleId) {
  const [employees, boardMembers] = await Promise.all([
    prisma.employee.findMany({ where: { roleId: Number(roleId) }, select: { id: true } }),
    prisma.boardMember.findMany({ where: { roleId: Number(roleId) }, select: { id: true } }),
  ]);
  await Promise.all([
    ...employees.map((e) => revokeRefreshTokensForEmployee(e.id)),
    ...boardMembers.map((b) => revokeRefreshTokensForBoardMember(b.id)),
  ]);
}

// API responses keep the exact same shape as before this change:
// employee.role is a plain string (e.g. "CEO"), not the relation object —
// this is what keeps the frontend working with zero changes.
function sanitize(employee) {
  const { passwordHash, roleId, ...rest } = employee;
  return { ...rest, role: employee.role?.name || employee.role };
}

module.exports = {
  register,
  login,
  boardLogin,
  refresh,
  logout,
  changePassword,
  changeBoardMemberPassword,
  changePasswordForActingUser,
  issueRefreshToken,
  signBoardAccessToken,
  hashToken,
  getPermissionKeysForRole,
  revokeRefreshTokensForEmployee,
  revokeRefreshTokensForBoardMember,
  revokeRefreshTokensForRoleHolders,
  generateTempPassword,
  generateNextStaffId,
};