const prisma = require("../config/prisma");

// Every nav item, admin view (includes disabled ones, so Super Admin can
// re-enable something without having to recreate it from scratch).
async function listAllNavItems() {
  return prisma.navItem.findMany({ orderBy: [{ section: "asc" }, { sortOrder: "asc" }] });
}

// What the Sidebar actually fetches — only enabled items. Filtering by
// role/permission/board-membership happens client-side (same logic the
// old hardcoded array used), since the Sidebar already has the current
// user's role/permissions/board-membership in context.
async function listEnabledNavItems() {
  return prisma.navItem.findMany({ where: { enabled: true }, orderBy: [{ section: "asc" }, { sortOrder: "asc" }] });
}

async function createNavItem(data) {
  const existing = await prisma.navItem.findUnique({ where: { key: data.key } });
  if (existing) throw new Error(`A nav item with key "${data.key}" already exists`);

  return prisma.navItem.create({
    data: {
      key: data.key,
      href: data.href,
      label: data.label,
      icon: data.icon,
      section: data.section || "main",
      sortOrder: data.sortOrder ?? 0,
      roles: data.roles || [],
      permissionKey: data.permissionKey || undefined,
      requiresEmployee: !!data.requiresEmployee,
      boardOversight: !!data.boardOversight,
      enabled: data.enabled ?? true,
    },
  });
}

async function updateNavItem(id, data) {
  const existing = await prisma.navItem.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error("Nav item not found");

  return prisma.navItem.update({
    where: { id: Number(id) },
    data: {
      href: data.href,
      label: data.label,
      icon: data.icon,
      section: data.section,
      sortOrder: data.sortOrder,
      roles: data.roles,
      permissionKey: data.permissionKey === "" ? null : data.permissionKey,
      requiresEmployee: data.requiresEmployee,
      boardOversight: data.boardOversight,
      enabled: data.enabled,
    },
  });
}

async function deleteNavItem(id) {
  await prisma.navItem.delete({ where: { id: Number(id) } });
}

module.exports = { listAllNavItems, listEnabledNavItems, createNavItem, updateNavItem, deleteNavItem };