const prisma = require("../config/prisma");
const dailyClient = require("../config/dailyClient");
const notificationService = require("./notificationService");

/**
 * Checks if a user has the mandate/authority to organise staff meetings.
 * Allowed:
 * 1. SUPER_ADMIN (system-wide bypass)
 * 2. CEO, DEPUTY_CEO, HR, PA
 * 3. Any role with "staff.meetings.manage" permission
 * 4. Any employee explicitly granted `canOrganizeMeetings: true` by Super Admin
 */
async function canUserOrganize(user) {
  if (!user) return false;
  if (user.role === "SUPER_ADMIN") return true;
  if (["CEO", "DEPUTY_CEO", "HR", "PA"].includes(user.role)) return true;
  if ((user.permissions || []).includes("staff.meetings.manage")) return true;
  if (user.canOrganizeMeetings) return true;

  if (user.id) {
    const emp = await prisma.employee.findUnique({
      where: { id: user.id },
      select: { canOrganizeMeetings: true },
    });
    if (emp?.canOrganizeMeetings) return true;
  }

  return false;
}

/**
 * Schedules a new staff meeting / video call.
 */
async function createStaffMeeting({ actingUser, data }) {
  const allowed = await canUserOrganize(actingUser);
  if (!allowed) {
    throw new Error("You do not have the mandate to organise staff meetings. Contact Super Admin to grant you access.");
  }

  const {
    title,
    description,
    scheduledAt,
    durationMinutes = 60,
    mode = "VIRTUAL", // IN_PERSON, VIRTUAL, HYBRID
    location,
    meetingLink: customMeetingLink,
    audienceType = "SELECTED", // ALL_STAFF, DEPARTMENT, SELECTED
    departmentId,
    employeeIds = [],
  } = data;

  if (!title || !title.trim()) {
    throw new Error("Meeting title is required");
  }

  const scheduledDate = new Date(scheduledAt);
  if (isNaN(scheduledDate.getTime())) {
    throw new Error("A valid scheduled date and time is required");
  }

  const needsVideoLink = mode === "VIRTUAL" || mode === "HYBRID";
  let meetingLink = customMeetingLink ? customMeetingLink.trim() : null;
  let dailyRoomName = null;

  // Auto-provision Daily.co room if needed and no custom link was supplied
  if (needsVideoLink && !meetingLink) {
    const sanitizedTitle = title.toLowerCase().replace(/[^a-z0-9]/g, "").substring(0, 15) || "call";
    const roomName = `ugbs-${sanitizedTitle}-${Date.now().toString(36)}`;
    const durationMs = (Number(durationMinutes) || 60) * 60 * 1000;
    const expiresAt = new Date(scheduledDate.getTime() + durationMs + 4 * 60 * 60 * 1000); // 4h grace period

    try {
      const room = await dailyClient.createRoom({ name: roomName, expiresAt });
      if (room && room.url) {
        meetingLink = room.url;
        dailyRoomName = room.name;
      }
    } catch (err) {
      console.warn("Daily.co room auto-creation error:", err.message);
      // If Daily.co key is not configured or failed, proceed without room or let user know
    }
  }

  // Create StaffMeeting in DB
  const meeting = await prisma.staffMeeting.create({
    data: {
      title: title.trim(),
      description: description ? description.trim() : null,
      scheduledAt: scheduledDate,
      durationMinutes: Number(durationMinutes) || 60,
      mode,
      location: location ? location.trim() : null,
      meetingLink,
      dailyRoomName,
      audienceType,
      departmentId: departmentId ? Number(departmentId) : null,
      createdById: actingUser.id,
      status: "SCHEDULED",
    },
  });

  // Resolve list of employee IDs to invite
  let targetEmployeeIds = new Set();

  if (audienceType === "ALL_STAFF") {
    const allEmployees = await prisma.employee.findMany({
      where: { active: true },
      select: { id: true },
    });
    allEmployees.forEach((e) => targetEmployeeIds.add(e.id));
  } else if (audienceType === "DEPARTMENT" && departmentId) {
    const deptEmployees = await prisma.employee.findMany({
      where: { departmentId: Number(departmentId), active: true },
      select: { id: true },
    });
    deptEmployees.forEach((e) => targetEmployeeIds.add(e.id));
  } else if (Array.isArray(employeeIds)) {
    employeeIds.forEach((id) => {
      const num = Number(id);
      if (!isNaN(num)) targetEmployeeIds.add(num);
    });
  }

  // Always include the organizer as accepted
  targetEmployeeIds.add(actingUser.id);

  // Bulk create invitations
  const invitationData = Array.from(targetEmployeeIds).map((empId) => ({
    staffMeetingId: meeting.id,
    employeeId: empId,
    rsvpStatus: empId === actingUser.id ? "ACCEPTED" : "PENDING",
    respondedAt: empId === actingUser.id ? new Date() : null,
  }));

  if (invitationData.length > 0) {
    await prisma.staffMeetingInvitation.createMany({
      data: invitationData,
      skipDuplicates: true,
    });
  }

  // Send notifications to all invited employees (excluding creator)
  const notifyIds = Array.from(targetEmployeeIds).filter((id) => id !== actingUser.id);
  const formattedDate = scheduledDate.toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const actorName = actingUser.name || `${actingUser.firstName || "Staff"} ${actingUser.lastName || ""}`.trim();

  for (const empId of notifyIds) {
    notificationService
      .notify(
        empId,
        `Staff Meeting: ${meeting.title}`,
        `${actorName} has invited you to a ${mode.toLowerCase()} staff meeting on ${formattedDate}.`
      )
      .catch((err) => console.error(`Failed to notify employee ${empId}:`, err.message));
  }

  return getStaffMeetingById({ id: meeting.id, actingUser });
}

/**
 * Lists staff meetings accessible to the user.
 * Organizers/Admins can see all meetings.
 * Regular employees see meetings they are invited to or all-staff meetings.
 */
async function listStaffMeetings({ actingUser, status, timeframe }) {
  const isOrganizer = await canUserOrganize(actingUser);

  const where = {};
  if (status) {
    where.status = status;
  }

  const now = new Date();
  if (timeframe === "upcoming") {
    where.scheduledAt = { gte: new Date(now.getTime() - 2 * 60 * 60 * 1000) }; // Include currently ongoing within 2h
  } else if (timeframe === "past") {
    where.scheduledAt = { lt: new Date(now.getTime() - 2 * 60 * 60 * 1000) };
  }

  // Access filter: organizers can view all; others see invited/all-staff/created
  if (!isOrganizer) {
    where.OR = [
      { audienceType: "ALL_STAFF" },
      { createdById: actingUser.id },
      { invitations: { some: { employeeId: actingUser.id } } },
    ];
  }

  const meetings = await prisma.staffMeeting.findMany({
    where,
    include: {
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          position: true,
          role: { select: { name: true } },
        },
      },
      department: { select: { id: true, name: true } },
      invitations: {
        where: { employeeId: actingUser.id },
        select: { rsvpStatus: true, attended: true },
      },
      _count: {
        select: { invitations: true },
      },
    },
    orderBy: { scheduledAt: timeframe === "past" ? "desc" : "asc" },
  });

  return meetings.map((m) => {
    const myInv = m.invitations[0] || null;
    const { invitations, ...rest } = m;
    return {
      ...rest,
      totalInvited: m._count.invitations,
      myRsvpStatus: myInv?.rsvpStatus || (m.audienceType === "ALL_STAFF" ? "PENDING" : null),
      myAttended: myInv?.attended || false,
    };
  });
}

/**
 * Gets details of a staff meeting including attendee roster and RSVP counts.
 */
async function getStaffMeetingById({ id, actingUser }) {
  const meetingId = Number(id);
  const meeting = await prisma.staffMeeting.findUnique({
    where: { id: meetingId },
    include: {
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          position: true,
          role: { select: { name: true } },
        },
      },
      department: { select: { id: true, name: true } },
      invitations: {
        include: {
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              position: true,
              department: { select: { name: true } },
            },
          },
        },
        orderBy: [{ rsvpStatus: "asc" }, { employee: { firstName: "asc" } }],
      },
    },
  });

  if (!meeting) {
    throw new Error("Staff meeting not found");
  }

  const isOrganizer = await canUserOrganize(actingUser);
  const isInvited = meeting.invitations.some((i) => i.employeeId === actingUser.id);
  const isAllStaff = meeting.audienceType === "ALL_STAFF";

  if (!isOrganizer && !isInvited && !isAllStaff && meeting.createdById !== actingUser.id) {
    throw new Error("You do not have permission to view this meeting");
  }

  const myInvitation = meeting.invitations.find((i) => i.employeeId === actingUser.id);

  const stats = {
    total: meeting.invitations.length,
    accepted: meeting.invitations.filter((i) => i.rsvpStatus === "ACCEPTED").length,
    declined: meeting.invitations.filter((i) => i.rsvpStatus === "DECLINED").length,
    pending: meeting.invitations.filter((i) => i.rsvpStatus === "PENDING").length,
  };

  return {
    ...meeting,
    myInvitation: myInvitation || null,
    stats,
  };
}

/**
 * Updates an existing staff meeting.
 */
async function updateStaffMeeting({ id, actingUser, data }) {
  const meetingId = Number(id);
  const existing = await prisma.staffMeeting.findUnique({ where: { id: meetingId } });
  if (!existing) throw new Error("Staff meeting not found");

  const isSuperAdmin = actingUser.role === "SUPER_ADMIN";
  const isCreator = existing.createdById === actingUser.id;
  const isAuthorized = await canUserOrganize(actingUser);

  if (!isSuperAdmin && !isCreator && !isAuthorized) {
    throw new Error("Not authorized to modify this meeting");
  }

  const {
    title,
    description,
    scheduledAt,
    durationMinutes,
    mode,
    location,
    meetingLink: customMeetingLink,
    employeeIds,
  } = data;

  const updateData = {};
  if (title) updateData.title = title.trim();
  if (description !== undefined) updateData.description = description ? description.trim() : null;
  if (scheduledAt) updateData.scheduledAt = new Date(scheduledAt);
  if (durationMinutes) updateData.durationMinutes = Number(durationMinutes);
  if (location !== undefined) updateData.location = location ? location.trim() : null;

  const newMode = mode || existing.mode;
  if (mode) updateData.mode = mode;

  // Handle Daily.co room lifecycle on mode switch
  const needsVideo = newMode === "VIRTUAL" || newMode === "HYBRID";
  if (!needsVideo && existing.dailyRoomName) {
    await dailyClient.deleteRoom(existing.dailyRoomName).catch(() => {});
    updateData.dailyRoomName = null;
    updateData.meetingLink = null;
  } else if (needsVideo && !existing.meetingLink && !customMeetingLink) {
    const sanitizedTitle = (updateData.title || existing.title).toLowerCase().replace(/[^a-z0-9]/g, "").substring(0, 15) || "call";
    const roomName = `ugbs-${sanitizedTitle}-${Date.now().toString(36)}`;
    const schedDate = updateData.scheduledAt || existing.scheduledAt;
    const dur = updateData.durationMinutes || existing.durationMinutes || 60;
    const expiresAt = new Date(schedDate.getTime() + dur * 60 * 1000 + 4 * 60 * 60 * 1000);

    try {
      const room = await dailyClient.createRoom({ name: roomName, expiresAt });
      if (room && room.url) {
        updateData.meetingLink = room.url;
        updateData.dailyRoomName = room.name;
      }
    } catch (err) {
      console.warn("Daily.co room creation failed on update:", err.message);
    }
  } else if (customMeetingLink !== undefined) {
    updateData.meetingLink = customMeetingLink ? customMeetingLink.trim() : null;
  }

  const updated = await prisma.staffMeeting.update({
    where: { id: meetingId },
    data: updateData,
  });

  // If new employee IDs passed, add new invitations
  if (Array.isArray(employeeIds) && employeeIds.length > 0) {
    const existingInvs = await prisma.staffMeetingInvitation.findMany({
      where: { staffMeetingId: meetingId },
      select: { employeeId: true },
    });
    const existingSet = new Set(existingInvs.map((i) => i.employeeId));
    const newToInvite = employeeIds.map(Number).filter((empId) => !isNaN(empId) && !existingSet.has(empId));

    if (newToInvite.length > 0) {
      await prisma.staffMeetingInvitation.createMany({
        data: newToInvite.map((empId) => ({
          staffMeetingId: meetingId,
          employeeId: empId,
          rsvpStatus: "PENDING",
        })),
        skipDuplicates: true,
      });

      for (const empId of newToInvite) {
        notificationService
          .notify(
            empId,
            `Meeting Invitation: ${updated.title}`,
            `You have been invited to a staff meeting scheduled for ${new Date(updated.scheduledAt).toLocaleString()}.`
          )
          .catch(() => {});
      }
    }
  }

  return getStaffMeetingById({ id: meetingId, actingUser });
}

/**
 * Cancels a staff meeting and deletes its Daily.co room.
 */
async function cancelStaffMeeting({ id, actingUser, reason }) {
  const meetingId = Number(id);
  const meeting = await prisma.staffMeeting.findUnique({
    where: { id: meetingId },
    include: { invitations: true },
  });

  if (!meeting) throw new Error("Staff meeting not found");

  const isSuperAdmin = actingUser.role === "SUPER_ADMIN";
  const isCreator = meeting.createdById === actingUser.id;
  const isAuthorized = await canUserOrganize(actingUser);

  if (!isSuperAdmin && !isCreator && !isAuthorized) {
    throw new Error("Not authorized to cancel this meeting");
  }

  // Clean up Daily.co room if provisioned
  if (meeting.dailyRoomName) {
    await dailyClient.deleteRoom(meeting.dailyRoomName).catch((err) => {
      console.warn("Daily.co room deletion error on cancel:", err.message);
    });
  }

  const updated = await prisma.staffMeeting.update({
    where: { id: meetingId },
    data: {
      status: "CANCELLED",
      meetingLink: null,
      dailyRoomName: null,
    },
  });

  // Notify all attendees
  const reasonText = reason ? ` Reason: ${reason}` : "";
  for (const inv of meeting.invitations) {
    if (inv.employeeId !== actingUser.id) {
      notificationService
        .notify(
          inv.employeeId,
          `Cancelled: ${meeting.title}`,
          `The staff meeting scheduled for ${new Date(meeting.scheduledAt).toLocaleString()} has been cancelled.${reasonText}`
        )
        .catch(() => {});
    }
  }

  return updated;
}

/**
 * Staff member RSVP response.
 */
async function rsvpStaffMeeting({ id, actingUser, rsvpStatus, excuseReason }) {
  const meetingId = Number(id);
  if (!["ACCEPTED", "DECLINED"].includes(rsvpStatus)) {
    throw new Error("rsvpStatus must be ACCEPTED or DECLINED");
  }

  const meeting = await prisma.staffMeeting.findUnique({ where: { id: meetingId } });
  if (!meeting) throw new Error("Staff meeting not found");
  if (meeting.status === "CANCELLED") throw new Error("This meeting has been cancelled");

  const invitation = await prisma.staffMeetingInvitation.upsert({
    where: {
      staffMeetingId_employeeId: {
        staffMeetingId: meetingId,
        employeeId: actingUser.id,
      },
    },
    update: {
      rsvpStatus,
      respondedAt: new Date(),
      excuseReason: excuseReason ? excuseReason.trim() : null,
    },
    create: {
      staffMeetingId: meetingId,
      employeeId: actingUser.id,
      rsvpStatus,
      respondedAt: new Date(),
      excuseReason: excuseReason ? excuseReason.trim() : null,
    },
  });

  return invitation;
}

/**
 * Super Admin grants or revokes the Meeting Organizer Mandate to a staff member.
 */
async function toggleMeetingMandate({ employeeId, canOrganize, actingUser }) {
  if (actingUser.role !== "SUPER_ADMIN") {
    throw new Error("Only Super Admin can grant or revoke meeting organizer mandates");
  }

  const id = Number(employeeId);
  const employee = await prisma.employee.findUnique({
    where: { id },
    include: { role: true, department: true },
  });

  if (!employee) throw new Error("Employee not found");

  const updated = await prisma.employee.update({
    where: { id },
    data: { canOrganizeMeetings: !!canOrganize },
    include: { role: true, department: true },
  });

  // Notify employee
  const statusMsg = canOrganize
    ? "You have been granted the mandate to organise staff video calls & meetings."
    : "Your meeting organiser mandate has been revoked by Super Admin.";

  notificationService
    .notify(id, "Meeting Organiser Mandate Updated", statusMsg)
    .catch(() => {});

  return {
    id: updated.id,
    firstName: updated.firstName,
    lastName: updated.lastName,
    email: updated.email,
    position: updated.position,
    role: updated.role?.name,
    department: updated.department?.name,
    canOrganizeMeetings: updated.canOrganizeMeetings,
  };
}

/**
 * Lists all employees who have the mandate to organise staff meetings.
 */
async function listMeetingOrganizers() {
  const employees = await prisma.employee.findMany({
    where: { active: true },
    include: {
      role: {
        include: {
          permissions: {
            include: { permission: true },
          },
        },
      },
      department: true,
    },
    orderBy: { firstName: "asc" },
  });

  return employees
    .filter((emp) => {
      const roleName = emp.role?.name;
      if (roleName === "SUPER_ADMIN" || ["CEO", "DEPUTY_CEO", "HR", "PA"].includes(roleName)) return true;
      if (emp.canOrganizeMeetings) return true;
      const permKeys = (emp.role?.permissions || []).map((rp) => rp.permission.key);
      return permKeys.includes("staff.meetings.manage");
    })
    .map((emp) => {
      const roleName = emp.role?.name;
      const isRoleBased = roleName === "SUPER_ADMIN" || ["CEO", "DEPUTY_CEO", "HR", "PA"].includes(roleName);
      return {
        id: emp.id,
        staffId: emp.staffId,
        firstName: emp.firstName,
        lastName: emp.lastName,
        name: `${emp.firstName} ${emp.lastName}`.trim(),
        email: emp.email,
        position: emp.position,
        role: roleName,
        department: emp.department?.name || "General",
        canOrganizeMeetings: emp.canOrganizeMeetings,
        mandateSource: isRoleBased ? "ROLE" : emp.canOrganizeMeetings ? "DIRECT_GRANT" : "PERMISSION",
      };
    });
}

module.exports = {
  canUserOrganize,
  createStaffMeeting,
  listStaffMeetings,
  getStaffMeetingById,
  updateStaffMeeting,
  cancelStaffMeeting,
  rsvpStaffMeeting,
  toggleMeetingMandate,
  listMeetingOrganizers,
};
