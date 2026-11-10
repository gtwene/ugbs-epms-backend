const prisma = require("../config/prisma");

async function enrichAuditLogs() {
  console.log("Starting Audit Log enrichment...");

  // 1. Fetch all employees and board members for lookup
  const employees = await prisma.employee.findMany({
    include: { role: true }
  });
  const empMap = new Map();
  for (const emp of employees) {
    const fullName = `${emp.firstName || ""} ${emp.lastName || ""}`.trim();
    empMap.set(emp.id, {
      id: emp.id,
      name: fullName || emp.email,
      email: emp.email,
      role: emp.role?.name || "EMPLOYEE",
    });
  }

  const boardMembers = await prisma.boardMember.findMany({
    include: { role: true }
  });
  const boardMap = new Map();
  for (const bm of boardMembers) {
    boardMap.set(bm.id, {
      id: bm.id,
      name: bm.name,
      email: bm.email,
      role: bm.role?.name || "BOARD_MEMBER",
    });
  }

  // 2. Update records where actorId is set, but actorName was just the role name
  const roleNameLogs = await prisma.auditLog.findMany({
    where: {
      actorId: { not: null },
      actorName: {
        in: [
          "EMPLOYEE",
          "SUPER_ADMIN",
          "CEO",
          "DEPUTY_CEO",
          "ACCOUNTANT",
          "HR",
          "MANAGER",
          "PERSONAL_ASSISTANT",
          "SUPERVISOR",
        ],
      },
    },
  });

  console.log(`Found ${roleNameLogs.length} logs with generic role name instead of real user name.`);
  let updatedRoleCount = 0;
  for (const log of roleNameLogs) {
    const emp = empMap.get(log.actorId);
    if (emp) {
      const updatedDesc = log.description.replace(
        new RegExp(`^${log.actorRole} \\(${log.actorName}\\)`),
        `${emp.name} (${log.actorRole})`
      );
      await prisma.auditLog.update({
        where: { id: log.id },
        data: {
          actorName: emp.name,
          actorEmail: log.actorEmail || emp.email,
          description: updatedDesc,
        },
      });
      updatedRoleCount++;
    }
  }
  console.log(`Updated ${updatedRoleCount} logs with employee real full names.`);

  // 3. Build IP & UserAgent mapping from identified logs
  const identifiedLogs = await prisma.auditLog.findMany({
    where: {
      actorId: { not: null },
      ipAddress: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: {
      actorId: true,
      actorName: true,
      actorEmail: true,
      actorRole: true,
      ipAddress: true,
      userAgent: true,
      createdAt: true,
    },
  });

  // Map by IP
  const ipToActor = new Map();
  for (const l of identifiedLogs) {
    const key = `${l.ipAddress}___${l.userAgent || ""}`;
    if (!ipToActor.has(key)) {
      ipToActor.set(key, {
        actorId: l.actorId,
        actorName: l.actorName,
        actorEmail: l.actorEmail,
        actorRole: l.actorRole,
      });
    }
  }

  // Also fallback to IP only
  const rawIpToActor = new Map();
  for (const l of identifiedLogs) {
    if (!rawIpToActor.has(l.ipAddress)) {
      rawIpToActor.set(l.ipAddress, {
        actorId: l.actorId,
        actorName: l.actorName,
        actorEmail: l.actorEmail,
        actorRole: l.actorRole,
      });
    }
  }

  // 4. Update 'Guest / Anonymous' records on /auth/refresh
  const anonRefreshLogs = await prisma.auditLog.findMany({
    where: {
      actorName: "Guest / Anonymous",
      description: { contains: "/auth/refresh" },
    },
  });

  console.log(`Found ${anonRefreshLogs.length} anonymous /auth/refresh logs to enrich.`);
  let enrichedAnonCount = 0;

  for (const log of anonRefreshLogs) {
    const exactKey = `${log.ipAddress}___${log.userAgent || ""}`;
    let match = ipToActor.get(exactKey) || rawIpToActor.get(log.ipAddress);

    const actorId = match?.actorId || null;
    const actorName = match?.actorName || "Identified User (Session Refresh)";
    const actorEmail = match?.actorEmail || null;
    const actorRole = match?.actorRole || "EMPLOYEE";

    const newDescription = match
      ? `${actorName} (${actorRole}) refreshed session token (POST /auth/refresh) [Status: 200]`
      : `Session token refreshed (POST /auth/refresh) [Status: 200]`;

    await prisma.auditLog.update({
      where: { id: log.id },
      data: {
        actorId,
        actorName,
        actorEmail,
        actorRole,
        action: "REFRESH",
        description: newDescription,
      },
    });
    enrichedAnonCount++;
  }

  console.log(`Enriched ${enrichedAnonCount} anonymous refresh logs with real user footprints!`);
  console.log("Enrichment complete.");
}

enrichAuditLogs()
  .catch((err) => {
    console.error("Enrichment failed:", err);
    process.exit(1);
  })
  .finally(() => {
    prisma.$disconnect();
    process.exit(0);
  });
