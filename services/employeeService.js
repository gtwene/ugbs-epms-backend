const bcrypt = require("bcryptjs");
const prisma = require("../config/prisma");
const authService = require("./authService");
const notificationService = require("./notificationService");
const { sendEmail } = require("../config/mailer");
const { sendSms }   = require("../config/sms");

// API responses keep the exact same shape as before this change: role is a
// plain string (e.g. "CEO"), not the relation object — that's what keeps
// the frontend working with zero changes despite roles now being dynamic.
function sanitize(employee) {
  if (!employee) return employee;
  const { passwordHash, roleId, ...rest } = employee;
  rest.role = employee.role?.name || employee.role;
  if (rest.supervisor) rest.supervisor = sanitize(rest.supervisor);
  if (rest.subordinates) rest.subordinates = rest.subordinates.map(sanitize);
  return rest;
}

const ROLE_INCLUDE = { role: true };

// Guards every id-based lookup below. Without this, a bad id (missing,
// "undefined" from a stray frontend URL, non-numeric) reaches Prisma as
// NaN/undefined and Prisma throws its own internal "Argument `id` is
// missing" error — technically correct, but useless to whoever reads it.
// This turns that into one clear message instead.
function toValidId(id, label = "id") {
  const n = Number(id);
  if (!id || !Number.isInteger(n) || n <= 0) {
    throw new Error(`Invalid ${label} provided: "${id}"`);
  }
  return n;
}

// item 16: staff archive. Defaults to active-only (matches prior behavior
// for every existing caller). Pass includeArchived=true to see everyone,
// or archivedOnly=true to see just the archived ("Archived Staff") list.
async function listEmployees({ departmentId, includeArchived, archivedOnly } = {}) {
  const where = {};
  if (departmentId) where.departmentId = Number(departmentId);
  if (archivedOnly === "true" || archivedOnly === true) {
    where.active = false;
  } else if (!(includeArchived === "true" || includeArchived === true)) {
    where.active = true;
  }

  const employees = await prisma.employee.findMany({
    where,
    include: { department: true, supervisor: { include: ROLE_INCLUDE }, ...ROLE_INCLUDE },
    orderBy: { lastName: "asc" },
  });
  return employees.map(sanitize);
}

// Anyone's direct reports — regardless of the viewer's own role, since
// supervisorId can point at any employee (a CEO, HR person, etc. can all
// supervise people directly without needing a "Supervisor" role tag).
async function getMyTeam(supervisorId) {
  const team = await prisma.employee.findMany({
    where: { supervisorId: Number(supervisorId) },
    include: { department: true, ...ROLE_INCLUDE },
    orderBy: { lastName: "asc" },
  });
  return team.map(sanitize);
}

async function getEmployeeById(id) {
  const validId = toValidId(id, "employee id");
  const employee = await prisma.employee.findUnique({
    where: { id: validId },
    include: {
      department: true,
      supervisor: { include: ROLE_INCLUDE },
      subordinates: { include: ROLE_INCLUDE },
      ...ROLE_INCLUDE,
    },
  });
  if (!employee) throw new Error("Employee not found");
  return sanitize(employee);
}

// data.role, if present, is a role NAME string (e.g. "CEO") — resolved to
// roleId here since Employee no longer has a scalar role field. Throws a
// clear error if that role doesn't exist yet, rather than silently failing.
async function updateEmployee(id, data) {
  const validId = toValidId(id, "employee id");
  const { role, ...rest } = data;
  const updateData = { ...rest };

  // Prisma's DateTime field requires a full ISO-8601 value.
  // An HTML <input type="date"> sends only "YYYY-MM-DD", which Prisma
  // rejects with "premature end of input". Wrapping it in new Date()
  // produces a valid Date object that Prisma can serialise correctly.
  if (updateData.dateHired) {
    updateData.dateHired = new Date(updateData.dateHired);
  }
  let roleChanged = false;

  if (role) {
    const roleRecord = await prisma.role.findUnique({ where: { name: role } });
    if (!roleRecord) {
      throw new Error(`Role "${role}" doesn't exist yet — ask Super Admin to create it first`);
    }
    const existing = await prisma.employee.findUnique({ where: { id: validId } });
    roleChanged = existing?.roleId !== roleRecord.id;
    updateData.roleId = roleRecord.id;
  }

  const employee = await prisma.employee.update({
    where: { id: validId },
    data: updateData,
    include: ROLE_INCLUDE,
  });

  // Role changes must actually take effect promptly — see the comment on
  // ACCESS_TOKEN_EXPIRY in authService.js for why this matters.
  if (roleChanged) {
    await authService.revokeRefreshTokensForEmployee(validId);
    await notificationService.notify(
      validId,
      "Your role has changed",
      `Your role is now ${employee.role?.name || employee.role}. Log out and back in if you don't see the change reflected yet.`
    );
  }

  return sanitize(employee);
}

// item 16: "Archive" is the same underlying action as the existing
// deactivate — kept as a distinct exported name so routes/UI can speak in
// archive/restore terms without changing what actually happens in the DB.
async function deactivateEmployee(id) {
  const validId = toValidId(id, "employee id");
  const employee = await prisma.employee.update({
    where: { id: validId },
    data: { active: false },
    include: ROLE_INCLUDE,
  });
  return sanitize(employee);
}

async function reactivateEmployee(id) {
  const validId = toValidId(id, "employee id");
  const employee = await prisma.employee.update({
    where: { id: validId },
    data: { active: true },
    include: ROLE_INCLUDE,
  });
  return sanitize(employee);
}

// item 7: Super Admin sets each person's yearly leave quota individually.
async function setAnnualLeaveDays(id, annualLeaveDays) {
  const validId = toValidId(id, "employee id");
  const employee = await prisma.employee.update({
    where: { id: validId },
    data: { annualLeaveDays: Number(annualLeaveDays) },
    include: ROLE_INCLUDE,
  });
  return sanitize(employee);
}

// For when someone's forgotten their password and can't self-serve (the
// voluntary change flow needs their CURRENT password, which is exactly
// what they don't have). Mirrors account creation: generates a fresh
// secure temp password, emails it, and forces them to set their own on
// next login — an admin never sets or even sees the actual password.
// Also revokes any existing session, so a device that was already
// logged in doesn't stay usable by whoever no longer should have it.
async function resetPassword(id) {
  const validId = toValidId(id, "employee id");
  const existing = await prisma.employee.findUnique({
    where: { id: validId },
    include: { role: true },
  });
  if (!existing) throw new Error("Employee not found");

  const tempPassword = authService.generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 10);

  await prisma.employee.update({
    where: { id: validId },
    data: { passwordHash, mustChangePassword: true },
  });
  await authService.revokeRefreshTokensForEmployee(validId);

  const loginUrl = process.env.FRONTEND_LOGIN_URL || "https://gtdc-eppms.example.com/login";

  // ── Email (fire-and-forget) ───────────────────────────────────────────────
  // Uses Mailtrap HTTP API (HTTPS/443) — not SMTP — so it works on Render.
  sendEmail({
    to: existing.email,
    subject: "Your GTDC EPPMS password has been reset",
    text: `Hi ${existing.firstName},\n\nYour EPPMS password was reset by an administrator.\n\nStaff ID: ${existing.staffId}\nEmail: ${existing.email}\nTemporary password: ${tempPassword}\n\nSign in at ${loginUrl}. You'll be asked to set your own password before you can do anything else.\n\nIf you didn't request this, contact your Super Admin immediately.`,
    html: `
      <p>Hi ${existing.firstName},</p>
      <p>Your EPPMS password was reset by an administrator.</p>
      <table cellpadding="6" style="border-collapse:collapse;margin:12px 0;">
        <tr><td><strong>Staff ID</strong></td><td>${existing.staffId}</td></tr>
        <tr><td><strong>Email</strong></td><td>${existing.email}</td></tr>
        <tr><td><strong>Temporary password</strong></td><td><code>${tempPassword}</code></td></tr>
      </table>
      <p>Sign in at <a href="${loginUrl}">${loginUrl}</a>. You'll be asked to set your own password before you can do anything else.</p>
      <p>If you didn't request this, contact your Super Admin immediately.</p>
    `,
  }).catch((err) => console.error("Failed to send password reset email:", err.message));

  // ── SMS (fire-and-forget) ─────────────────────────────────────────────────
  // Sends via mNotify. Skips silently if MNOTIFY_API_KEY is not yet set.
  sendSms({
    to:  existing.phone,
    msg: `GTDC EPPMS: Hi ${existing.firstName}, your password was reset by an admin. Temp password: ${tempPassword}. Login: ${loginUrl}`,
  }).catch((err) => console.error("Failed to send password reset SMS:", err.message));

  return {
    reset: true,
    target: {
      id: existing.id,
      staffId: existing.staffId,
      name: `${existing.firstName} ${existing.lastName}`.trim(),
      email: existing.email,
      phone: existing.phone,
      position: existing.position,
      role: existing.role?.name || "EMPLOYEE",
    },
    deliveryChannels: [existing.email ? "EMAIL" : null, existing.phone ? "SMS" : null].filter(Boolean),
  };
}

module.exports = {
  listEmployees,
  getMyTeam,
  getEmployeeById,
  updateEmployee,
  deactivateEmployee,
  archiveEmployee: deactivateEmployee,
  reactivateEmployee,
  setAnnualLeaveDays,
  resetPassword,
};