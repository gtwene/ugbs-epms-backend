const prisma = require("../config/prisma");

// item 6: board.manage permission holders (CEO/Deputy CEO/Super Admin by
// default, delegable) OR an explicit Board Chairman role — same pattern
// as meeting creation.
async function createCommittee({ name, description, actingUser }) {
  if (!actingUser) throw new Error("Not authenticated");
  const isAuthorized =
    actingUser.role === "SUPER_ADMIN" ||
    actingUser.role === "BOARD_CHAIRMAN" ||
    (actingUser.permissions || []).includes("board.manage");
  if (!isAuthorized) {
    throw new Error("Only Board Management or the Board Chairman can create a committee.");
  }
  return prisma.committee.create({ data: { name, description } });
}

async function listCommittees() {
  return prisma.committee.findMany({
    include: {
      memberships: {
        include: {
          boardMember: {
            select: { id: true, firstName: true, lastName: true, email: true, title: true },
          },
        },
      },
    },
    orderBy: { name: "asc" },
  });
}

async function getCommitteeById(id) {
  const committee = await prisma.committee.findUnique({
    where: { id: Number(id) },
    include: {
      memberships: {
        include: {
          boardMember: {
            select: { id: true, firstName: true, lastName: true, email: true, title: true },
          },
        },
      },
    },
  });
  if (!committee) throw new Error("Committee not found");
  return committee;
}

async function addMember({ committeeId, boardMemberId, role }) {
  return prisma.committeeMembership.create({
    data: {
      committeeId: Number(committeeId),
      boardMemberId: Number(boardMemberId),
      role: role || "MEMBER",
    },
  });
}

// item 15: "the committee can assign roles" — lets that committee's own
// CHAIRPERSON reassign a fellow member's role (e.g. promote someone to
// VICE_CHAIRPERSON or SECRETARY), not just Super Admin via board.manage.
// actingBoardMemberId is whoever is calling this (from req.user.boardMemberId);
// actingRole is their staff role string, if any (Super Admin/broad permission
// bypasses the chairperson check entirely).
async function assertCanAssignRoles({ committeeId, actingBoardMemberId, actingRole }) {
  if (["SUPER_ADMIN"].includes(actingRole)) return;
  if (!actingBoardMemberId) {
    throw new Error("Only that committee's chairperson can assign roles");
  }
  const membership = await prisma.committeeMembership.findUnique({
    where: { committeeId_boardMemberId: { committeeId: Number(committeeId), boardMemberId: Number(actingBoardMemberId) } },
  });
  if (!membership || membership.role !== "CHAIRPERSON") {
    throw new Error("Only that committee's chairperson can assign roles");
  }
}

async function updateMemberRole({ committeeId, boardMemberId, role, actingBoardMemberId, actingRole }) {
  await assertCanAssignRoles({ committeeId, actingBoardMemberId, actingRole });
  return prisma.committeeMembership.update({
    where: {
      committeeId_boardMemberId: { committeeId: Number(committeeId), boardMemberId: Number(boardMemberId) },
    },
    data: { role },
  });
}

async function removeMember({ committeeId, boardMemberId }) {
  return prisma.committeeMembership.delete({
    where: {
      committeeId_boardMemberId: {
        committeeId: Number(committeeId),
        boardMemberId: Number(boardMemberId),
      },
    },
  });
}

module.exports = { createCommittee, listCommittees, getCommitteeById, addMember, updateMemberRole, removeMember };