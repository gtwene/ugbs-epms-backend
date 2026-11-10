const prisma = require("../config/prisma");
const authService = require("./authService");
const notificationService = require("./notificationService");

async function createRole({ name, description }) {
  const existing = await prisma.role.findUnique({ where: { name } });
  if (existing) throw new Error(`A role named "${name}" already exists`);

  return prisma.role.create({ data: { name, description } });
}

async function listRoles() {
  return prisma.role.findMany({
    include: {
      permissions: { include: { permission: true } },
      _count: { select: { employees: true, boardMembers: true } },
    },
    orderBy: { name: "asc" },
  });
}

async function getRoleById(id) {
  const role = await prisma.role.findUnique({
    where: { id: Number(id) },
    include: {
      permissions: { include: { permission: true } },
      employees: { select: { id: true, firstName: true, lastName: true, staffId: true, active: true } },
      boardMembers: { select: { id: true, firstName: true, lastName: true, email: true, active: true } },
    },
  });
  if (!role) throw new Error("Role not found");
  return role;
}

// Quick-assign from the role's own detail page — resolves which
// principal type this id belongs to and sets its roleId directly, so
// assigning a role doesn't require hunting down that person's own
// profile page first.
async function assignRoleToEmployee(roleId, employeeId) {
  const role = await prisma.role.findUnique({ where: { id: Number(roleId) } });
  if (!role) throw new Error("Role not found");
  const employee = await prisma.employee.update({ where: { id: Number(employeeId) }, data: { roleId: role.id } });
  await authService.revokeRefreshTokensForEmployee(employeeId);
  await notificationService.notify(
    employeeId,
    "Your role has changed",
    `Your role is now ${role.name}. Log out and back in if you don't see the change reflected yet.`
  );
  return employee;
}

async function assignRoleToBoardMember(roleId, boardMemberId) {
  const role = await prisma.role.findUnique({ where: { id: Number(roleId) } });
  if (!role) throw new Error("Role not found");
  const boardMember = await prisma.boardMember.update({ where: { id: Number(boardMemberId) }, data: { roleId: role.id } });
  await authService.revokeRefreshTokensForBoardMember(boardMemberId);
  await notificationService.notifyBoardMember(
    boardMemberId,
    "Your role has changed",
    `Your role is now ${role.name}. Log out and back in if you don't see the change reflected yet.`
  );
  return boardMember;
}

async function updateRole(id, { name, description }) {
  const role = await prisma.role.findUnique({ where: { id: Number(id) } });
  if (!role) throw new Error("Role not found");
  if (role.isSystemRole && name && name !== role.name) {
    throw new Error("Can't rename a system role — create a new one instead");
  }

  return prisma.role.update({
    where: { id: role.id },
    data: { name, description },
  });
}

// Blocked if the role is a seeded system default, or still assigned to
// anyone — deleting it out from under an active employee/board member
// would leave their account with no valid role.
async function deleteRole(id) {
  const role = await prisma.role.findUnique({
    where: { id: Number(id) },
    include: { _count: { select: { employees: true, boardMembers: true } } },
  });
  if (!role) throw new Error("Role not found");
  if (role.isSystemRole) throw new Error("Can't delete a system default role");
  if (role._count.employees > 0 || role._count.boardMembers > 0) {
    throw new Error(
      `${role._count.employees + role._count.boardMembers} people are still assigned this role — reassign them first`
    );
  }

  await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
  return prisma.role.delete({ where: { id: role.id } });
}

// Replaces the role's entire permission set with exactly the given list of
// permission keys — pass an empty array to clear all permissions.
// Every current holder of a role, whether staff or a standalone board
// member, gets told when that role's permissions change — mirrors
// revokeRefreshTokensForRoleHolders' own lookup.
async function notifyRoleHolders(role) {
  const [employees, boardMembers] = await Promise.all([
    prisma.employee.findMany({ where: { roleId: role.id }, select: { id: true } }),
    prisma.boardMember.findMany({ where: { roleId: role.id }, select: { id: true } }),
  ]);
  const title = "Your permissions have changed";
  const message = `What you can do as "${role.name}" has been updated. Log out and back in if you don't see the change reflected yet.`;
  await Promise.all([
    ...employees.map((e) => notificationService.notify(e.id, title, message)),
    ...boardMembers.map((b) => notificationService.notifyBoardMember(b.id, title, message)),
  ]);
}

async function setRolePermissions(roleId, permissionKeys) {
  const role = await prisma.role.findUnique({ where: { id: Number(roleId) } });
  if (!role) throw new Error("Role not found");

  const permissions = await prisma.permission.findMany({ where: { key: { in: permissionKeys } } });
  const foundKeys = new Set(permissions.map((p) => p.key));
  const missing = permissionKeys.filter((k) => !foundKeys.has(k));
  if (missing.length > 0) {
    throw new Error(`Unknown permission key(s): ${missing.join(", ")}`);
  }

  await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
  await prisma.rolePermission.createMany({
    data: permissions.map((p) => ({ roleId: role.id, permissionId: p.id })),
  });

  // Every current holder of this role needs to feel the change promptly —
  // see the comment on ACCESS_TOKEN_EXPIRY in authService.js for why.
  await authService.revokeRefreshTokensForRoleHolders(role.id);
  await notifyRoleHolders(role);

  return getRoleById(role.id);
}

async function createPermission({ key, description }) {
  const existing = await prisma.permission.findUnique({ where: { key } });
  if (existing) throw new Error(`Permission "${key}" already exists`);

  return prisma.permission.create({ data: { key, description } });
}

async function listPermissions() {
  return prisma.permission.findMany({ orderBy: { key: "asc" } });
}

module.exports = {
  createRole,
  listRoles,
  getRoleById,
  updateRole,
  deleteRole,
  setRolePermissions,
  createPermission,
  listPermissions,
  assignRoleToEmployee,
  assignRoleToBoardMember,
};