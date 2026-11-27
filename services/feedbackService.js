const prisma = require("../config/prisma");
const notificationService = require("./notificationService");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");

let schemaReadyPromise = null;

/**
 * Ensures StudentFeedback & FeedbackReceiver tables plus COURSE_REP, SCHOOL_ADMIN,
 * and feedback.* / nav.feedback.view permissions exist cleanly on boot.
 */
function ensureFeedbackSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      // PostgreSQL DDL (single statement per $executeRawUnsafe call)
      const ddlStatements = [
        `CREATE TABLE IF NOT EXISTS "StudentFeedback" (
          "id" SERIAL PRIMARY KEY,
          "ticketNumber" TEXT NOT NULL,
          "title" TEXT NOT NULL,
          "description" TEXT NOT NULL,
          "category" TEXT NOT NULL DEFAULT 'FACILITY',
          "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
          "status" TEXT NOT NULL DEFAULT 'PENDING',
          "evidenceUrl" TEXT,
          "location" TEXT,
          "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
          "submitterName" TEXT,
          "submitterEmail" TEXT,
          "submitterPhone" TEXT,
          "studentId" TEXT,
          "submitterUserId" INTEGER REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
          "assignedToId" INTEGER REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
          "actionTaken" TEXT,
          "resolutionNotes" TEXT,
          "resolvedAt" TIMESTAMP(3),
          "resolvedById" INTEGER REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "StudentFeedback_ticketNumber_key" ON "StudentFeedback"("ticketNumber")`,
        `CREATE INDEX IF NOT EXISTS "StudentFeedback_status_idx" ON "StudentFeedback"("status")`,
        `CREATE INDEX IF NOT EXISTS "StudentFeedback_category_idx" ON "StudentFeedback"("category")`,
        `CREATE INDEX IF NOT EXISTS "StudentFeedback_priority_idx" ON "StudentFeedback"("priority")`,
        `CREATE INDEX IF NOT EXISTS "StudentFeedback_assignedToId_idx" ON "StudentFeedback"("assignedToId")`,
        `CREATE INDEX IF NOT EXISTS "StudentFeedback_createdAt_idx" ON "StudentFeedback"("createdAt")`,
        `CREATE TABLE IF NOT EXISTS "FeedbackReceiver" (
          "id" SERIAL PRIMARY KEY,
          "employeeId" INTEGER NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE,
          "label" TEXT,
          "isDefault" BOOLEAN NOT NULL DEFAULT false,
          "receiveEmail" BOOLEAN NOT NULL DEFAULT true,
          "receivePush" BOOLEAN NOT NULL DEFAULT true,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "FeedbackReceiver_employeeId_key" ON "FeedbackReceiver"("employeeId")`,
        `CREATE INDEX IF NOT EXISTS "FeedbackReceiver_employeeId_idx" ON "FeedbackReceiver"("employeeId")`,
      ];

      for (const ddl of ddlStatements) {
        await prisma.$executeRawUnsafe(ddl);
      }

      // Check first-time existence so admin permission edits persist across restarts
      const [existingDocPerm, existingFeedbackPerm] = await Promise.all([
        prisma.permission.findUnique({ where: { key: "nav.documents.view" } }),
        prisma.permission.findUnique({ where: { key: "feedback.submit" } }),
      ]);

      // Seed permissions idempotently
      const perms = [
        { key: "feedback.submit", description: "Submit classroom, facility, and student feedback with photo evidence" },
        { key: "feedback.manage", description: "Review feedback reports, record action decisions, and configure School Administrators" },
        { key: "nav.feedback.view", description: "Show the Feedback link in the sidebar" },
        { key: "nav.documents.view", description: "Show and access the Documents library in the sidebar" },
      ];
      for (const p of perms) {
        await prisma.permission.upsert({
          where: { key: p.key },
          update: { description: p.description },
          create: p,
        });
      }

      const permRows = await prisma.permission.findMany({
        where: {
          key: {
            in: [
              "feedback.submit",
              "feedback.manage",
              "nav.feedback.view",
              "nav.documents.view",
              "nav.dashboard.view",
              "nav.notifications.view",
              "employees.view",
            ],
          },
        },
      });
      const permByKey = Object.fromEntries(permRows.map((p) => [p.key, p.id]));

      // Create COURSE_REP only if missing (starts minimal — Admin assigns additional permissions in Roles & Permissions)
      const existingCourseRep = await prisma.role.findUnique({ where: { name: "COURSE_REP" } });
      if (!existingCourseRep) {
        const courseRepRole = await prisma.role.create({
          data: {
            name: "COURSE_REP",
            description: "Course Representative — submits classroom & facility feedback with photo evidence (other modules assigned by Admin)",
            isSystemRole: false,
          },
        });
        const courseRepData = ["nav.feedback.view", "feedback.submit"]
          .map((k) => permByKey[k])
          .filter(Boolean)
          .map((permissionId) => ({ roleId: courseRepRole.id, permissionId }));
        if (courseRepData.length > 0) {
          await prisma.rolePermission.createMany({ data: courseRepData, skipDuplicates: true });
        }
      }

      // Create SCHOOL_ADMIN only if missing
      const existingSchoolAdmin = await prisma.role.findUnique({ where: { name: "SCHOOL_ADMIN" } });
      if (!existingSchoolAdmin) {
        const schoolAdminRole = await prisma.role.create({
          data: {
            name: "SCHOOL_ADMIN",
            description: "School Administrator — receives classroom & facility feedback, reviews photos, and records repair/action decisions",
            isSystemRole: false,
          },
        });
        const schoolAdminKeys = [
          "nav.dashboard.view",
          "nav.feedback.view",
          "nav.documents.view",
          "nav.notifications.view",
          "employees.view",
          "feedback.submit",
          "feedback.manage",
        ];
        const schoolAdminData = schoolAdminKeys
          .map((k) => permByKey[k])
          .filter(Boolean)
          .map((permissionId) => ({ roleId: schoolAdminRole.id, permissionId }));
        if (schoolAdminData.length > 0) {
          await prisma.rolePermission.createMany({ data: schoolAdminData, skipDuplicates: true });
        }
      }

      // One-time grant of Documents permission to staff roles (never to COURSE_REP — Admin assigns it manually if needed)
      if (!existingDocPerm && permByKey["nav.documents.view"]) {
        const docStaffRoles = ["SUPER_ADMIN", "CEO", "DEPUTY_CEO", "HR", "SCHOOL_ADMIN", "ACCOUNTANT", "PA", "SUPERVISOR", "EMPLOYEE"];
        for (const roleName of docStaffRoles) {
          const r = await prisma.role.findUnique({ where: { name: roleName } });
          if (r) {
            await prisma.rolePermission.createMany({
              data: [{ roleId: r.id, permissionId: permByKey["nav.documents.view"] }],
              skipDuplicates: true,
            });
          }
        }
      }

      // One-time initial grant of feedback permissions to existing staff roles when first introduced
      if (!existingFeedbackPerm) {
        const managerRoles = ["SUPER_ADMIN", "CEO", "DEPUTY_CEO", "HR"];
        const managerPermIds = [permByKey["nav.feedback.view"], permByKey["feedback.submit"], permByKey["feedback.manage"]].filter(Boolean);
        for (const roleName of managerRoles) {
          const r = await prisma.role.findUnique({ where: { name: roleName } });
          if (r && managerPermIds.length > 0) {
            await prisma.rolePermission.createMany({
              data: managerPermIds.map((permissionId) => ({ roleId: r.id, permissionId })),
              skipDuplicates: true,
            });
          }
        }

        const staffRoles = ["EMPLOYEE", "SUPERVISOR", "PA", "ACCOUNTANT"];
        const submitPermIds = [permByKey["nav.feedback.view"], permByKey["feedback.submit"]].filter(Boolean);
        for (const roleName of staffRoles) {
          const r = await prisma.role.findUnique({ where: { name: roleName } });
          if (r && submitPermIds.length > 0) {
            await prisma.rolePermission.createMany({
              data: submitPermIds.map((permissionId) => ({ roleId: r.id, permissionId })),
              skipDuplicates: true,
            });
          }
        }
      }
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

const VALID_CATEGORIES = new Set(["FACILITY", "ACADEMIC", "STAFF_SERVICE", "SAFETY_INCIDENT", "SUGGESTION", "OTHER"]);
const VALID_PRIORITIES = new Set(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
const VALID_STATUSES = new Set(["PENDING", "UNDER_REVIEW", "IN_PROGRESS", "RESOLVED", "DISMISSED"]);

const FEEDBACK_INCLUDE = {
  submitterUser: {
    select: { id: true, staffId: true, firstName: true, lastName: true, email: true, role: { select: { name: true } } },
  },
  assignedTo: {
    select: { id: true, staffId: true, firstName: true, lastName: true, email: true, position: true, role: { select: { name: true } } },
  },
  resolvedBy: {
    select: { id: true, staffId: true, firstName: true, lastName: true, email: true },
  },
};

function canManageFeedback(actingUser) {
  if (!actingUser) return false;
  if (["SUPER_ADMIN", "SCHOOL_ADMIN", "CEO", "DEPUTY_CEO", "HR"].includes(actingUser.role)) return true;
  return (actingUser.permissions || []).includes("feedback.manage");
}

function generateTicketNumber() {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `UGBS-FB-${year}-${rand}`;
}

async function listReceivers() {
  await ensureFeedbackSchema();

  const configured = await prisma.feedbackReceiver.findMany({
    include: {
      employee: {
        select: {
          id: true,
          staffId: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          position: true,
          active: true,
          role: { select: { name: true } },
          department: { select: { name: true } },
        },
      },
    },
    orderBy: [{ isDefault: "desc" }, { id: "asc" }],
  });

  const activeConfigured = configured.filter((r) => r.employee && r.employee.active);
  const configuredEmpIds = new Set(activeConfigured.map((r) => r.employeeId));

  // Also automatically surface active employees with SCHOOL_ADMIN role even if not manually registered yet
  const schoolAdmins = await prisma.employee.findMany({
    where: { active: true, role: { name: "SCHOOL_ADMIN" } },
    select: {
      id: true,
      staffId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      position: true,
      role: { select: { name: true } },
      department: { select: { name: true } },
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });

  const virtualReceivers = schoolAdmins
    .filter((emp) => !configuredEmpIds.has(emp.id))
    .map((emp, idx) => ({
      id: null,
      employeeId: emp.id,
      label: emp.position || "School Administrator",
      isDefault: activeConfigured.length === 0 && idx === 0,
      receiveEmail: true,
      receivePush: true,
      isAutoSchoolAdmin: true,
      employee: emp,
    }));

  return [...activeConfigured, ...virtualReceivers];
}

async function listStaffCandidates() {
  await ensureFeedbackSchema();
  return prisma.employee.findMany({
    where: { active: true, role: { name: { not: "COURSE_REP" } } },
    select: {
      id: true,
      staffId: true,
      firstName: true,
      lastName: true,
      email: true,
      position: true,
      role: { select: { name: true } },
      department: { select: { name: true } },
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
}

async function upsertReceiver({ employeeId, label, isDefault, receiveEmail = true, receivePush = true }) {
  await ensureFeedbackSchema();
  const empId = Number(employeeId);
  if (!empId) throw new Error("Please select an employee / School Administrator");

  const emp = await prisma.employee.findUnique({ where: { id: empId } });
  if (!emp || !emp.active) throw new Error("Selected staff member is invalid or inactive");

  if (isDefault) {
    await prisma.feedbackReceiver.updateMany({ data: { isDefault: false } });
  }

  return prisma.feedbackReceiver.upsert({
    where: { employeeId: empId },
    create: {
      employeeId: empId,
      label: (label || emp.position || "School Administrator").trim(),
      isDefault: Boolean(isDefault),
      receiveEmail: Boolean(receiveEmail),
      receivePush: Boolean(receivePush),
    },
    update: {
      label: label !== undefined ? (label ? String(label).trim() : null) : undefined,
      isDefault: isDefault !== undefined ? Boolean(isDefault) : undefined,
      receiveEmail: receiveEmail !== undefined ? Boolean(receiveEmail) : undefined,
      receivePush: receivePush !== undefined ? Boolean(receivePush) : undefined,
    },
    include: {
      employee: {
        select: { id: true, staffId: true, firstName: true, lastName: true, email: true, position: true },
      },
    },
  });
}

async function removeReceiver(id) {
  await ensureFeedbackSchema();
  const existing = await prisma.feedbackReceiver.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error("Receiver entry not found");
  await prisma.feedbackReceiver.delete({ where: { id: existing.id } });
  return { deleted: true, id: existing.id };
}

async function createFeedback(data = {}, file, actingUser) {
  await ensureFeedbackSchema();

  const title = (data.title || "").trim();
  const description = (data.description || "").trim();
  if (!title) throw new Error("Please provide a short title for the issue or feedback.");
  if (!description) throw new Error("Please describe the issue or feedback.");

  const category = VALID_CATEGORIES.has(data.category) ? data.category : "FACILITY";
  const priority = VALID_PRIORITIES.has(data.priority) ? data.priority : "MEDIUM";
  const location = data.location ? String(data.location).trim() : null;
  const studentId = data.studentId ? String(data.studentId).trim() : null;
  const isAnonymous = data.isAnonymous === true || data.isAnonymous === "true";

  // Fetch acting user details from DB for clean submitter attribution
  const submitter = await prisma.employee.findUnique({
    where: { id: Number(actingUser.id) },
    select: { id: true, staffId: true, firstName: true, lastName: true, email: true, phone: true },
  });

  // Resolve target School Administrator(s)
  const receivers = await listReceivers();
  let assignedToId = data.assignedToId ? Number(data.assignedToId) : null;
  if (!assignedToId) {
    const defaultReceiver = receivers.find((r) => r.isDefault) || receivers[0];
    assignedToId = defaultReceiver?.employeeId || null;
  }

  let evidenceUrl = data.evidenceUrl ? String(data.evidenceUrl).trim() : null;
  if (file) {
    const uploaded = await uploadBufferToCloudinary(file.buffer, {
      folder: "ugbs-eppms/feedback",
      public_id: `feedback-${Date.now()}`,
      mimetype: file.mimetype,
    });
    evidenceUrl = uploaded.secure_url;
  }

  let ticketNumber = generateTicketNumber();
  for (let i = 0; i < 4; i++) {
    const clash = await prisma.studentFeedback.findUnique({ where: { ticketNumber } });
    if (!clash) break;
    ticketNumber = generateTicketNumber();
  }

  const created = await prisma.studentFeedback.create({
    data: {
      ticketNumber,
      title,
      description,
      category,
      priority,
      status: "PENDING",
      evidenceUrl,
      location,
      isAnonymous,
      submitterName: isAnonymous
        ? "Anonymous Course Rep"
        : submitter
        ? `${submitter.firstName} ${submitter.lastName}`.trim()
        : actingUser.name || actingUser.email,
      submitterEmail: isAnonymous ? null : submitter?.email || actingUser.email || null,
      submitterPhone: isAnonymous ? null : submitter?.phone || null,
      studentId: studentId || submitter?.staffId || null,
      submitterUserId: Number(actingUser.id),
      assignedToId,
    },
    include: FEEDBACK_INCLUDE,
  });

  // Alert School Administrator(s) immediately
  try {
    const recipientMap = new Map();
    if (assignedToId) {
      recipientMap.set(assignedToId, { receiveEmail: true, receivePush: true });
    }
    for (const r of receivers) {
      if (!recipientMap.has(r.employeeId)) {
        recipientMap.set(r.employeeId, {
          receiveEmail: r.receiveEmail !== false,
          receivePush: r.receivePush !== false,
        });
      }
    }

    // Fallback to CEO / SUPER_ADMIN only if zero receivers / SCHOOL_ADMIN configured
    if (recipientMap.size === 0) {
      const admins = await prisma.employee.findMany({
        where: { active: true, role: { name: { in: ["SCHOOL_ADMIN", "SUPER_ADMIN", "CEO"] } } },
        select: { id: true },
      });
      for (const a of admins) recipientMap.set(a.id, { receiveEmail: true, receivePush: true });
    }

    const locPart = location ? ` at ${location}` : "";
    const msg = `${created.submitterName} reported "${title}"${locPart} [${priority} · ${category}]. Ticket: ${created.ticketNumber}.${
      evidenceUrl ? " Photo evidence attached." : ""
    } Review & decide under Feedback (/feedback).`;

    await Promise.allSettled(
      Array.from(recipientMap.entries()).map(([empId, prefs]) =>
        notificationService.notify(empId, `New Course Rep Feedback: ${title}`, msg, {
          email: prefs.receiveEmail,
          sms: prefs.receivePush,
        })
      )
    );
  } catch (err) {
    console.warn("Failed notifying School Administrator of feedback:", err.message);
  }

  return created;
}

async function listFeedback({ status, category, priority, search } = {}, actingUser) {
  await ensureFeedbackSchema();

  const isManager = canManageFeedback(actingUser);
  const where = {};

  if (!isManager) {
    where.submitterUserId = Number(actingUser.id);
  }
  if (status && status !== "ALL" && VALID_STATUSES.has(status)) where.status = status;
  if (category && category !== "ALL" && VALID_CATEGORIES.has(category)) where.category = category;
  if (priority && priority !== "ALL" && VALID_PRIORITIES.has(priority)) where.priority = priority;

  const rows = await prisma.studentFeedback.findMany({
    where,
    include: FEEDBACK_INCLUDE,
    orderBy: [{ createdAt: "desc" }],
  });

  const q = (search || "").trim().toLowerCase();
  const items = q
    ? rows.filter((r) => {
        const hay = `${r.ticketNumber || ""} ${r.title || ""} ${r.description || ""} ${r.location || ""} ${r.submitterName || ""} ${r.studentId || ""} ${r.actionTaken || ""}`.toLowerCase();
        return hay.includes(q);
      })
    : rows;

  const baseWhere = isManager ? {} : { submitterUserId: Number(actingUser.id) };
  const allForSummary = await prisma.studentFeedback.findMany({
    where: baseWhere,
    select: { status: true, priority: true },
  });

  const summary = {
    total: allForSummary.length,
    pending: allForSummary.filter((x) => x.status === "PENDING").length,
    inProgress: allForSummary.filter((x) => x.status === "UNDER_REVIEW" || x.status === "IN_PROGRESS").length,
    resolved: allForSummary.filter((x) => x.status === "RESOLVED").length,
  };

  return { items, summary, canManage: isManager };
}

async function updateFeedbackDecision(id, { status, priority, assignedToId, actionTaken, resolutionNotes } = {}, actingUser) {
  await ensureFeedbackSchema();
  if (!canManageFeedback(actingUser)) {
    const err = new Error("Only School Administrators or authorized managers can record decisions.");
    err.status = 403;
    throw err;
  }

  const existing = await prisma.studentFeedback.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error("Feedback ticket not found.");

  const nextStatus = status && VALID_STATUSES.has(status) ? status : existing.status;
  const nextPriority = priority && VALID_PRIORITIES.has(priority) ? priority : existing.priority;
  const isClosing = nextStatus === "RESOLVED" || nextStatus === "DISMISSED";

  const updated = await prisma.studentFeedback.update({
    where: { id: existing.id },
    data: {
      status: nextStatus,
      priority: nextPriority,
      assignedToId:
        assignedToId !== undefined
          ? assignedToId
            ? Number(assignedToId)
            : null
          : existing.assignedToId || Number(actingUser.id),
      actionTaken:
        actionTaken !== undefined
          ? actionTaken
            ? String(actionTaken).trim()
            : null
          : existing.actionTaken,
      resolutionNotes:
        resolutionNotes !== undefined
          ? resolutionNotes
            ? String(resolutionNotes).trim()
            : null
          : existing.resolutionNotes,
      resolvedAt: isClosing ? existing.resolvedAt || new Date() : null,
      resolvedById: isClosing ? Number(actingUser.id) : null,
    },
    include: FEEDBACK_INCLUDE,
  });

  // Notify the Course Rep / Submitter about the School Administrator's decision
  if (updated.submitterUserId && Number(updated.submitterUserId) !== Number(actingUser.id)) {
    const statusText = nextStatus.replace("_", " ");
    const decisionNote = updated.actionTaken ? ` Decision: ${updated.actionTaken}.` : "";
    notificationService
      .notify(
        updated.submitterUserId,
        `Feedback Update (${updated.ticketNumber}): ${statusText}`,
        `School Administration updated "${updated.title}" to ${statusText}.${decisionNote}`,
        { email: true, sms: true }
      )
      .catch((err) => console.warn("Failed notifying submitter of decision:", err.message));
  }

  return updated;
}

async function deleteFeedback(id, actingUser) {
  await ensureFeedbackSchema();
  const existing = await prisma.studentFeedback.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error("Feedback ticket not found.");

  const isManager = canManageFeedback(actingUser);
  const isOwnerPending =
    existing.submitterUserId &&
    Number(existing.submitterUserId) === Number(actingUser.id) &&
    existing.status === "PENDING";

  if (!isManager && !isOwnerPending) {
    const err = new Error("You don't have permission to delete this feedback report.");
    err.status = 403;
    throw err;
  }

  await prisma.studentFeedback.delete({ where: { id: existing.id } });
  return { deleted: true, id: existing.id };
}

module.exports = {
  ensureFeedbackSchema,
  listReceivers,
  listStaffCandidates,
  upsertReceiver,
  removeReceiver,
  createFeedback,
  listFeedback,
  updateFeedbackDecision,
  deleteFeedback,
};
