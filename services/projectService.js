const prisma = require("../config/prisma");
const notificationService = require("./notificationService");
const noticeService = require("./noticeService");

const MEMBER_SELECT = { id: true, firstName: true, lastName: true, email: true, position: true };

// item 14: only a committee CHAIRPERSON (or Super Admin / broad permission)
// may create a project scoped to that committee.
async function assertCanScopeToCommittee(committeeId, employeeId) {
  const employee = await prisma.employee.findUnique({ where: { id: Number(employeeId) }, include: { boardMemberProfile: true } });
  if (!employee?.boardMemberProfile) {
    throw new Error("Only a board member can create a committee-scoped project");
  }
  const membership = await prisma.committeeMembership.findUnique({
    where: { committeeId_boardMemberId: { committeeId: Number(committeeId), boardMemberId: employee.boardMemberProfile.id } },
  });
  if (!membership || membership.role !== "CHAIRPERSON") {
    throw new Error("Only that committee's chairperson can create a project for it");
  }
}

// item 6/9: any employee can spin up a project and becomes its first
// LEADER. If committeeId is set (item 14), only that committee's
// chairperson may create it, and members can only be drawn from that
// committee's own roster (enforced in addMember below).
async function createProject({ createdById, name, description, resourcesNeeded, targetAmount, committeeId, memberIds, status }) {
  if (committeeId) {
    await assertCanScopeToCommittee(committeeId, createdById);
  }

  const project = await prisma.project.create({
    data: {
      name,
      description,
      resourcesNeeded,
      targetAmount: targetAmount != null ? Number(targetAmount) : undefined,
      status: status === "PIPELINE" ? "PIPELINE" : "ACTIVE", // item 4: log as pipeline, or start active as before
      createdById: Number(createdById),
      committeeId: committeeId ? Number(committeeId) : undefined,
      members: {
        create: [
          { employeeId: Number(createdById), role: "LEADER" },
          ...(memberIds || [])
            .filter((id) => Number(id) !== Number(createdById))
            .map((id) => ({ employeeId: Number(id), role: "MEMBER" })),
        ],
      },
    },
    include: { members: { include: { employee: { select: MEMBER_SELECT } } } },
  });

  await Promise.all(
    project.members
      .filter((m) => m.employeeId !== Number(createdById))
      .map((m) => notificationService.notify(m.employeeId, "Added to a project", `You've been added to the project "${name}".`))
  );

  const creator = await prisma.employee.findUnique({
    where: { id: Number(createdById) },
    select: { firstName: true, lastName: true },
  });
  const creatorName = creator ? `${creator.firstName} ${creator.lastName}` : "Someone";
  await noticeService.createSystemNotice({
    title: project.status === "PIPELINE" ? "Future project logged" : "New project logged",
    body:
      project.status === "PIPELINE"
        ? `${creatorName} logged a future project idea: "${name}".`
        : `${creatorName} logged a new project: "${name}".`,
    category: "Project",
  });

  return project;
}

// Self-edit only, by whoever originally created it (not the project
// leader if leadership has since been handed off — creation and
// leadership are tracked separately). Editable any time before the
// project is archived — this covers both regular ACTIVE projects and
// PIPELINE ideas, since they're the same model just a different status.
async function updateProject({ projectId, actingEmployeeId, name, description, resourcesNeeded, targetAmount, committeeId }) {
  const existing = await prisma.project.findUnique({ where: { id: Number(projectId) } });
  if (!existing) throw new Error("Project not found");
  if (existing.createdById !== Number(actingEmployeeId)) {
    throw new Error("You can only edit projects you created");
  }
  if (existing.status === "ARCHIVED") {
    throw new Error("This project has been archived and can no longer be edited");
  }
  if (committeeId !== undefined && committeeId !== existing.committeeId) {
    await assertCanScopeToCommittee(committeeId, actingEmployeeId);
  }

  return prisma.project.update({
    where: { id: existing.id },
    data: {
      name: name !== undefined ? name : undefined,
      description: description !== undefined ? description : undefined,
      resourcesNeeded: resourcesNeeded !== undefined ? resourcesNeeded : undefined,
      targetAmount: targetAmount !== undefined ? (targetAmount != null ? Number(targetAmount) : null) : undefined,
      committeeId: committeeId !== undefined ? (committeeId ? Number(committeeId) : null) : undefined,
    },
  });
}

// Any project you lead or are a member of, or (for CEO/Super Admin/Board
// Chairman) every project company-wide (item 6, plus explicit "Board
// Chairman sees all activities" visibility). Defaults to ACTIVE so every
// existing caller (the Projects page) is unaffected; item 4 passes
// status: "PIPELINE" to list future/proposed projects instead.
async function listMyProjects({ employeeId, role, status }) {
  const projectStatus = status === "PIPELINE" ? "PIPELINE" : "ACTIVE";

  if (["CEO", "SUPER_ADMIN", "BOARD_CHAIRMAN"].includes(role)) {
    return prisma.project.findMany({
      where: { status: projectStatus },
      include: { members: { include: { employee: { select: MEMBER_SELECT } } }, committee: true },
      orderBy: { createdAt: "desc" },
    });
  }
  return prisma.project.findMany({
    where: { status: projectStatus, members: { some: { employeeId: Number(employeeId) } } },
    include: { members: { include: { employee: { select: MEMBER_SELECT } } }, committee: true },
    orderBy: { createdAt: "desc" },
  });
}

async function getProjectById(id) {
  const project = await prisma.project.findUnique({
    where: { id: Number(id) },
    include: {
      members: { include: { employee: { select: MEMBER_SELECT } } },
      tasks: true,
      committee: true,
      createdBy: { select: MEMBER_SELECT },
    },
  });
  if (!project) throw new Error("Project not found");
  return project;
}

// Only an existing LEADER on the project (or Super Admin/CEO) can add
// members — matches "leaders have access... and approval right" (item 6).
async function assertIsLeaderOrAdmin(projectId, employeeId, role) {
  if (["CEO", "SUPER_ADMIN", "BOARD_CHAIRMAN"].includes(role)) return;
  const membership = await prisma.projectMember.findUnique({
    where: { projectId_employeeId: { projectId: Number(projectId), employeeId: Number(employeeId) } },
  });
  if (!membership || membership.role !== "LEADER") {
    throw new Error("Only a project leader can do this");
  }
}

async function addMember({ projectId, actingEmployeeId, actingRole, employeeId, role }) {
  await assertIsLeaderOrAdmin(projectId, actingEmployeeId, actingRole);

  const project = await prisma.project.findUnique({ where: { id: Number(projectId) } });
  if (!project) throw new Error("Project not found");

  // item 14: committee-scoped projects can only invite members of that same committee.
  if (project.committeeId) {
    const target = await prisma.employee.findUnique({ where: { id: Number(employeeId) }, include: { boardMemberProfile: true } });
    const targetMembership = target?.boardMemberProfile
      ? await prisma.committeeMembership.findUnique({
          where: { committeeId_boardMemberId: { committeeId: project.committeeId, boardMemberId: target.boardMemberProfile.id } },
        })
      : null;
    if (!targetMembership) {
      throw new Error("This project belongs to a committee — you can only invite members of that committee");
    }
  }

  const membership = await prisma.projectMember.create({
    data: { projectId: Number(projectId), employeeId: Number(employeeId), role: role || "MEMBER" },
    include: { employee: { select: MEMBER_SELECT } },
  });

  await notificationService.notify(Number(employeeId), "Added to a project", `You've been added to the project "${project.name}".`);
  return membership;
}

async function removeMember({ projectId, actingEmployeeId, actingRole, employeeId }) {
  await assertIsLeaderOrAdmin(projectId, actingEmployeeId, actingRole);
  return prisma.projectMember.delete({
    where: { projectId_employeeId: { projectId: Number(projectId), employeeId: Number(employeeId) } },
  });
}

// item 3: the CURRENT leader hands the role to a fellow member — this is
// a handoff, not a promotion alongside the existing leader, so the acting
// leader steps down to MEMBER in the same transaction. (CEO/Super
// Admin/Board Chairman can also do this, same as every other
// leader-only action, without needing to already be on the project.)
async function reassignLeader({ projectId, actingEmployeeId, actingRole, newLeaderEmployeeId }) {
  await assertIsLeaderOrAdmin(projectId, actingEmployeeId, actingRole);

  const newLeaderMembership = await prisma.projectMember.findUnique({
    where: { projectId_employeeId: { projectId: Number(projectId), employeeId: Number(newLeaderEmployeeId) } },
  });
  if (!newLeaderMembership) {
    throw new Error("That person isn't a member of this project yet — add them first");
  }

  const [, promoted] = await prisma.$transaction([
    prisma.projectMember.updateMany({
      where: { projectId: Number(projectId), role: "LEADER" },
      data: { role: "MEMBER" },
    }),
    prisma.projectMember.update({
      where: { projectId_employeeId: { projectId: Number(projectId), employeeId: Number(newLeaderEmployeeId) } },
      data: { role: "LEADER" },
      include: { employee: { select: MEMBER_SELECT } },
    }),
  ]);

  await notificationService.notify(
    Number(newLeaderEmployeeId),
    "You're now the project lead",
    "You've been made the leader of a project."
  );

  return promoted;
}

async function archiveProject({ projectId, actingEmployeeId, actingRole }) {
  await assertIsLeaderOrAdmin(projectId, actingEmployeeId, actingRole);
  return prisma.project.update({ where: { id: Number(projectId) }, data: { status: "ARCHIVED" } });
}

// item 4: a pipeline (future/proposed) project becomes a real, active one
// once it's ready to actually be staffed and worked on.
async function activateProject({ projectId, actingEmployeeId, actingRole }) {
  await assertIsLeaderOrAdmin(projectId, actingEmployeeId, actingRole);
  const project = await prisma.project.findUnique({ where: { id: Number(projectId) } });
  if (!project) throw new Error("Project not found");
  if (project.status !== "PIPELINE") throw new Error("Only a pipeline project can be activated");

  return prisma.project.update({ where: { id: Number(projectId) }, data: { status: "ACTIVE" } });
}

// ============================================================
// Fundraising contributions — e.g. a "Fundraising" committee/board
// project where members pledge and later pay an amount toward a target.
// Either a staff Employee or a standalone external BoardMember can
// contribute (contributions are the one part of the Projects module that
// isn't Employee-only, since external directors need to be able to pledge
// too, not just staff).
// ============================================================

const CONTRIBUTOR_SELECT = { id: true, firstName: true, lastName: true, email: true };

// Any authenticated employee or board member may pledge to any active
// project — deliberately not restricted to formal ProjectMembers, since
// a fundraising drive is usually meant to solicit contributions broadly,
// not just from the small group formally staffing the project.
async function pledgeContribution({ projectId, actingEmployeeId, actingBoardMemberId, amount, note }) {
  if (!actingEmployeeId && !actingBoardMemberId) {
    throw new Error("Not authenticated");
  }
  const numericAmount = Number(amount);
  if (!numericAmount || numericAmount <= 0) {
    throw new Error("Contribution amount must be a positive number");
  }

  const project = await prisma.project.findUnique({ where: { id: Number(projectId) } });
  if (!project) throw new Error("Project not found");
  if (project.status !== "ACTIVE") throw new Error("Can't contribute to an archived project");

  const contribution = await prisma.contribution.create({
    data: {
      projectId: Number(projectId),
      employeeId: actingEmployeeId ? Number(actingEmployeeId) : undefined,
      boardMemberId: actingBoardMemberId ? Number(actingBoardMemberId) : undefined,
      amount: numericAmount,
      note,
    },
    include: { employee: { select: CONTRIBUTOR_SELECT }, boardMember: { select: CONTRIBUTOR_SELECT } },
  });

  // Let the project's leaders know a new pledge came in.
  const leaders = await prisma.projectMember.findMany({
    where: { projectId: Number(projectId), role: "LEADER" },
    select: { employeeId: true },
  });
  await Promise.all(
    leaders.map((l) =>
      notificationService.notify(
        l.employeeId,
        "New contribution pledged",
        `A new pledge of ${numericAmount} came in for "${project.name}".`
      )
    )
  );

  return contribution;
}

// Only a project leader (or CEO/Super Admin) can mark a pledge as paid —
// this is the financial-confirmation step, not something the pledger
// self-certifies.
async function markContributionPaid({ contributionId, actingEmployeeId, actingRole }) {
  const contribution = await prisma.contribution.findUnique({ where: { id: Number(contributionId) } });
  if (!contribution) throw new Error("Contribution not found");
  await assertIsLeaderOrAdmin(contribution.projectId, actingEmployeeId, actingRole);

  return prisma.contribution.update({
    where: { id: Number(contributionId) },
    data: { status: "PAID", paidAt: new Date() },
    include: { employee: { select: CONTRIBUTOR_SELECT }, boardMember: { select: CONTRIBUTOR_SELECT } },
  });
}

// Every pledge/payment for a project, plus running totals against its
// fundraising target so the frontend doesn't have to sum it itself.
async function listContributions(projectId) {
  const project = await prisma.project.findUnique({ where: { id: Number(projectId) } });
  if (!project) throw new Error("Project not found");

  const contributions = await prisma.contribution.findMany({
    where: { projectId: Number(projectId) },
    include: { employee: { select: CONTRIBUTOR_SELECT }, boardMember: { select: CONTRIBUTOR_SELECT } },
    orderBy: { createdAt: "desc" },
  });

  const totalPledged = contributions.reduce((sum, c) => sum + c.amount, 0);
  const totalPaid = contributions.filter((c) => c.status === "PAID").reduce((sum, c) => sum + c.amount, 0);

  return {
    targetAmount: project.targetAmount,
    totalPledged,
    totalPaid,
    percentFunded: project.targetAmount ? Math.min(1, totalPaid / project.targetAmount) : null,
    contributions,
  };
}

module.exports = {
  createProject,
  updateProject,
  listMyProjects,
  getProjectById,
  addMember,
  removeMember,
  reassignLeader,
  archiveProject,
  activateProject,
  pledgeContribution,
  markContributionPaid,
  listContributions,
};