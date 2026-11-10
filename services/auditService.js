const prisma = require("../config/prisma");

/**
 * Record an audit log event asynchronously.
 * Designed to never throw or block normal business operations.
 */
async function record({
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
  status = "SUCCESS",
}) {
  try {
    let sanitizedDetails = details;
    if (typeof details === "object" && details !== null) {
      const copy = { ...details };
      // Redact sensitive credentials if present
      delete copy.password;
      delete copy.passwordHash;
      delete copy.currentPassword;
      delete copy.newPassword;
      delete copy.refreshToken;
      sanitizedDetails = JSON.stringify(copy);
    }

    return await prisma.auditLog.create({
      data: {
        actorId: actorId ? Number(actorId) : null,
        actorName: actorName || "Anonymous / System",
        actorEmail: actorEmail || null,
        actorRole: actorRole || "SYSTEM",
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
        action: (action || "ACTION").toUpperCase(),
        module: (module || "SYSTEM").toUpperCase(),
        entityId: entityId ? String(entityId) : null,
        description: description || "System event occurred",
        details: sanitizedDetails || null,
        status,
      },
    });
  } catch (err) {
    console.error("Audit log record failed:", err.message);
    return null;
  }
}

/**
 * List audit logs with comprehensive filtering options
 */
async function listLogs({
  actorId,
  actorRole,
  module,
  action,
  status,
  search,
  startDate,
  endDate,
  excludeRefreshes,
  limit = 200,
  page = 1,
} = {}) {
  const where = {};

  if (actorId) where.actorId = Number(actorId);
  if (actorRole) where.actorRole = actorRole;
  if (module) where.module = module;
  if (action) where.action = action;
  if (status) where.status = status;

  if (excludeRefreshes === "true" || excludeRefreshes === true) {
    where.action = { not: "REFRESH" };
  }

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  if (search) {
    where.OR = [
      { actorName: { contains: search } },
      { actorEmail: { contains: search } },
      { description: { contains: search } },
      { entityId: { contains: search } },
      { details: { contains: search } },
      { ipAddress: { contains: search } },
    ];
  }

  const take = Math.min(Number(limit) || 100, 500);
  const skip = (Math.max(1, Number(page)) - 1) * take;

  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      skip,
    }),
  ]);

  return { total, page: Number(page), limit: take, logs };
}

/**
 * Summary metrics for management decisions
 */
async function getAuditStats() {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());

  const [totalEvents, todayCount, weekCount, moduleCounts, roleCounts] = await Promise.all([
    prisma.auditLog.count(),
    prisma.auditLog.count({ where: { createdAt: { gte: startOfDay } } }),
    prisma.auditLog.count({ where: { createdAt: { gte: startOfWeek } } }),
    prisma.auditLog.groupBy({
      by: ["module"],
      _count: { id: true },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    }),
    prisma.auditLog.groupBy({
      by: ["actorRole"],
      _count: { id: true },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    }),
  ]);

  return {
    totalEvents,
    todayCount,
    weekCount,
    byModule: moduleCounts.map((m) => ({ module: m.module, count: m._count.id })),
    byRole: roleCounts.map((r) => ({ role: r.actorRole, count: r._count.id })),
  };
}

module.exports = {
  record,
  listLogs,
  getAuditStats,
};
