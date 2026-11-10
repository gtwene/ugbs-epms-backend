const prisma = require("../config/prisma");

const INCLUDE = {
  hostEmployee: { select: { id: true, firstName: true, lastName: true } },
  loggedBy: { select: { id: true, firstName: true, lastName: true } },
};

async function checkIn({ visitorName, organization, purpose, hostEmployeeId, loggedById }) {
  return prisma.visitorLog.create({
    data: {
      visitorName,
      organization,
      purpose,
      hostEmployeeId: hostEmployeeId ? Number(hostEmployeeId) : undefined,
      loggedById: Number(loggedById),
    },
    include: INCLUDE,
  });
}

async function checkOut(id) {
  const existing = await prisma.visitorLog.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error("Visitor entry not found");
  if (existing.checkOutTime) throw new Error("This visitor has already been checked out");

  return prisma.visitorLog.update({
    where: { id: existing.id },
    data: { checkOutTime: new Date() },
    include: INCLUDE,
  });
}

// date is "YYYY-MM-DD" — defaults to today so reception's default view
// is "who's here right now", not the entire history at once.
async function list({ date } = {}) {
  const targetDate = date ? new Date(date) : new Date();
  const start = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  return prisma.visitorLog.findMany({
    where: { checkInTime: { gte: start, lt: end } },
    include: INCLUDE,
    orderBy: { checkInTime: "desc" },
  });
}

module.exports = { checkIn, checkOut, list };