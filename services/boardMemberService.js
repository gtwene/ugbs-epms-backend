const bcrypt = require("bcryptjs");
const prisma = require("../config/prisma");
const authService = require("./authService");
const notificationService = require("./notificationService");
const { sendEmail } = require("../config/mailer");

const safeSelect = {
  id: true,
  employeeId: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  title: true,
  role: true, // relation — flattened to a plain name string by flattenRole() below
  appointedDate: true,
  tenureEndDate: true,
  bio: true,
  active: true,
  createdAt: true,
  updatedAt: true,
};

// Keeps the API response shape simple: role as a plain string (e.g.
// "BOARD_CHAIRMAN") or null, not the relation object.
function flattenRole(boardMember) {
  if (!boardMember) return boardMember;
  return { ...boardMember, role: boardMember.role?.name || null };
}

function boardWelcomeEmailHtml({ firstName, email, tempPassword, loginUrl }) {
  return `
    <p>Hi ${firstName},</p>
    <p>You've been added as a Board Member on the GTDC Enterprise Performance and Productivity Management System (EPPMS).</p>
    <table cellpadding="6" style="border-collapse:collapse;margin:12px 0;">
      <tr><td><strong>Email</strong></td><td>${email}</td></tr>
      <tr><td><strong>Temporary password</strong></td><td><code>${tempPassword}</code></td></tr>
    </table>
    <p>Sign in at <a href="${loginUrl}">${loginUrl}</a> — choose "Board Member" on the sign-in screen —
    with the details above. You'll be asked to set your own password before you can do anything else;
    the temporary one above only works once.</p>
    <p>If you weren't expecting this, please contact your board administrator.</p>
  `;
}

async function createBoardMember({
  firstName,
  lastName,
  email,
  phone,
  title,
  appointedDate,
  tenureEndDate,
  bio,
  employeeId,
  roleName, // optional — gives this board member real authority (e.g. "BOARD_CHAIRMAN") even without a staff account
}) {
  const existing = await prisma.boardMember.findUnique({ where: { email } });
  if (existing) throw new Error("A board member with this email already exists");

  if (employeeId) {
    const employee = await prisma.employee.findUnique({ where: { id: Number(employeeId) } });
    if (!employee) throw new Error("Linked employee not found");
    const alreadyLinked = await prisma.boardMember.findUnique({ where: { employeeId: Number(employeeId) } });
    if (alreadyLinked) throw new Error("This employee is already linked to a board member profile");
  }

  let roleId;
  if (roleName) {
    const roleRecord = await prisma.role.findUnique({ where: { name: roleName } });
    if (!roleRecord) throw new Error(`Role "${roleName}" doesn't exist yet — ask Super Admin to create it first`);
    roleId = roleRecord.id;
  }

  // A linked board member authenticates through their existing staff
  // login and needs no password of their own here at all. A standalone
  // one gets a system-generated temp password, same as a new employee —
  // Super Admin never sees or chooses it.
  let tempPassword, passwordHash;
  if (!employeeId) {
    tempPassword = authService.generateTempPassword();
    passwordHash = await bcrypt.hash(tempPassword, 10);
  }

  const boardMember = await prisma.boardMember.create({
    data: {
      firstName,
      lastName,
      email,
      phone,
      title,
      roleId,
      appointedDate: appointedDate ? new Date(appointedDate) : undefined,
      tenureEndDate: tenureEndDate ? new Date(tenureEndDate) : undefined,
      bio,
      employeeId: employeeId ? Number(employeeId) : undefined,
      passwordHash,
      mustChangePassword: !employeeId,
    },
    select: safeSelect,
  });

  if (tempPassword) {
    const loginUrl = process.env.FRONTEND_LOGIN_URL || "https://gtdc-eppms.example.com/login";
    // Fire-and-forget — do NOT await, Render will kill the request if SMTP stalls.
    sendEmail({
      to: email,
      subject: "Your GTDC EPPMS board access",
      text: `Hi ${firstName},\n\nYou've been added as a Board Member on EPPMS.\n\nEmail: ${email}\nTemporary password: ${tempPassword}\n\nSign in at ${loginUrl} (choose "Board Member"). You'll be asked to set your own password before you can do anything else.`,
      html: boardWelcomeEmailHtml({ firstName, email, tempPassword, loginUrl }),
    }).catch((err) => console.error("Failed to send board welcome email:", err.message));
  }

  return flattenRole(boardMember);
}

// item 16: board member archive — defaults to active-only (unchanged
// behavior for existing callers). Pass includeArchived=true for everyone,
// or archivedOnly=true for just the "Archived" list.
async function listBoardMembers({ includeArchived, archivedOnly } = {}) {
  const where = {};
  if (archivedOnly === "true" || archivedOnly === true) {
    where.active = false;
  } else if (!(includeArchived === "true" || includeArchived === true)) {
    where.active = true;
  }
  const boardMembers = await prisma.boardMember.findMany({ where, select: safeSelect, orderBy: { lastName: "asc" } });
  return boardMembers.map(flattenRole);
}

async function getBoardMemberById(id) {
  const boardMember = await prisma.boardMember.findUnique({
    where: { id: Number(id) },
    select: {
      ...safeSelect,
      committeeMemberships: { include: { committee: true } },
      conflictOfInterestDeclarations: true,
    },
  });
  if (!boardMember) throw new Error("Board member not found");
  return flattenRole(boardMember);
}

// data.roleName, if present, is a role NAME string — resolved to roleId here.
async function updateBoardMember(id, data) {
  const { password, roleName, ...rest } = data;
  const updateData = { ...rest };
  if (rest.appointedDate) updateData.appointedDate = new Date(rest.appointedDate);
  if (rest.tenureEndDate) updateData.tenureEndDate = new Date(rest.tenureEndDate);

  let roleChanged = false;
  if (roleName) {
    const roleRecord = await prisma.role.findUnique({ where: { name: roleName } });
    if (!roleRecord) throw new Error(`Role "${roleName}" doesn't exist yet — ask Super Admin to create it first`);
    const existing = await prisma.boardMember.findUnique({ where: { id: Number(id) } });
    roleChanged = existing?.roleId !== roleRecord.id;
    updateData.roleId = roleRecord.id;
  }

  const boardMember = await prisma.boardMember.update({
    where: { id: Number(id) },
    data: updateData,
    select: safeSelect,
  });

  // Role changes must actually take effect promptly — see the comment on
  // ACCESS_TOKEN_EXPIRY in authService.js for why this matters.
  if (roleChanged) {
    await authService.revokeRefreshTokensForBoardMember(id);
    await notificationService.notifyBoardMember(
      id,
      "Your role has changed",
      `Your role is now ${boardMember.role?.name || boardMember.role}. Log out and back in if you don't see the change reflected yet.`
    );
  }

  return flattenRole(boardMember);
}

// Same idea as employeeService.resetPassword — only meaningful for a
// standalone board member (no linked staff account), since a linked one
// has no password of their own to reset; they'd go through the
// employee-side reset instead.
async function resetPassword(id) {
  const existing = await prisma.boardMember.findUnique({
    where: { id: Number(id) },
    include: { role: true },
  });
  if (!existing) throw new Error("Board member not found");
  if (existing.employeeId) {
    throw new Error("This board member signs in through their staff account — reset their password from Employees instead.");
  }

  const tempPassword = authService.generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 10);

  await prisma.boardMember.update({
    where: { id: Number(id) },
    data: { passwordHash, mustChangePassword: true },
  });
  await authService.revokeRefreshTokensForBoardMember(id);

  const loginUrl = process.env.FRONTEND_LOGIN_URL || "https://gtdc-eppms.example.com/login";
  // Fire-and-forget — do NOT await, Render will kill the request if SMTP stalls.
  sendEmail({
    to: existing.email,
    subject: "Your GTDC EPPMS board access has been reset",
    text: `Hi ${existing.firstName || existing.name},\n\nYour EPPMS password was reset by an administrator.\n\nEmail: ${existing.email}\nTemporary password: ${tempPassword}\n\nSign in at ${loginUrl} (choose "Board Member"). You'll be asked to set your own password before you can do anything else.\n\nIf you didn't request this, contact your Super Admin immediately.`,
    html: `
      <p>Hi ${existing.firstName || existing.name},</p>
      <p>Your EPPMS board access password was reset by an administrator.</p>
      <table cellpadding="6" style="border-collapse:collapse;margin:12px 0;">
        <tr><td><strong>Email</strong></td><td>${existing.email}</td></tr>
        <tr><td><strong>Temporary password</strong></td><td><code>${tempPassword}</code></td></tr>
      </table>
      <p>Sign in at <a href="${loginUrl}">${loginUrl}</a> — choose "Board Member". You'll be asked to set your own password before you can do anything else.</p>
      <p>If you didn't request this, contact your Super Admin immediately.</p>
    `,
  }).catch((err) => console.error("Failed to send board password reset email:", err.message));

  return {
    reset: true,
    target: {
      id: existing.id,
      name: existing.name,
      email: existing.email,
      role: existing.role?.name || "BOARD_MEMBER",
    },
    deliveryChannels: ["EMAIL"],
  };
}

async function deactivateBoardMember(id) {
  const boardMember = await prisma.boardMember.update({
    where: { id: Number(id) },
    data: { active: false },
    select: safeSelect,
  });
  return flattenRole(boardMember);
}

async function reactivateBoardMember(id) {
  const boardMember = await prisma.boardMember.update({
    where: { id: Number(id) },
    data: { active: true },
    select: safeSelect,
  });
  return flattenRole(boardMember);
}

async function declareConflictOfInterest({ boardMemberId, description, decisionId }) {
  return prisma.conflictOfInterestDeclaration.create({
    data: {
      boardMemberId: Number(boardMemberId),
      description,
      decisionId: decisionId ? Number(decisionId) : undefined,
    },
  });
}

module.exports = {
  createBoardMember,
  listBoardMembers,
  getBoardMemberById,
  updateBoardMember,
  deactivateBoardMember,
  archiveBoardMember: deactivateBoardMember, // item 16: archive alias
  reactivateBoardMember,
  declareConflictOfInterest,
  resetPassword,
};