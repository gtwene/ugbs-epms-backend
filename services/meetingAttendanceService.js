const prisma = require("../config/prisma");

async function checkIn({ boardMeetingId, boardMemberId, lat, lng, accuracy, virtual }) {
  return prisma.meetingAttendance.upsert({
    where: {
      boardMeetingId_boardMemberId: {
        boardMeetingId: Number(boardMeetingId),
        boardMemberId: Number(boardMemberId),
      },
    },
    update: {
      checkInTime: new Date(),
      checkInLat: lat,
      checkInLng: lng,
      checkInAccuracyM: accuracy,
      status: virtual ? "VIRTUAL" : "PRESENT",
    },
    create: {
      boardMeetingId: Number(boardMeetingId),
      boardMemberId: Number(boardMemberId),
      checkInTime: new Date(),
      checkInLat: lat,
      checkInLng: lng,
      checkInAccuracyM: accuracy,
      status: virtual ? "VIRTUAL" : "PRESENT",
    },
  });
}

async function getAttendanceForMeeting(meetingId) {
  return prisma.meetingAttendance.findMany({
    where: { boardMeetingId: Number(meetingId) },
    include: { boardMember: { select: { id: true, firstName: true, lastName: true, title: true } } },
  });
}

// Quorum = simple majority (>50%) of everyone invited to this meeting.
// Present and Virtual attendees both count toward quorum; Excused/Absent don't.
async function getQuorumStatus(meetingId) {
  const totalInvited = await prisma.meetingInvitation.count({
    where: { boardMeetingId: Number(meetingId) },
  });

  const presentCount = await prisma.meetingAttendance.count({
    where: {
      boardMeetingId: Number(meetingId),
      status: { in: ["PRESENT", "VIRTUAL"] },
    },
  });

  const quorumThreshold = Math.ceil(totalInvited / 2);

  return {
    totalInvited,
    presentCount,
    quorumThreshold,
    quorumMet: presentCount >= quorumThreshold && totalInvited > 0,
  };
}

module.exports = { checkIn, getAttendanceForMeeting, getQuorumStatus };