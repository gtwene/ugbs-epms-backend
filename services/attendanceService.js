const prisma = require("../config/prisma");
const { distanceMeters } = require("../utils/geo");

async function checkIn({ employeeId, officeLocationId, lat, lng, accuracy, note }) {
  const allOffices = await prisma.officeLocation.findMany();
  if (!allOffices.length) throw new Error("No office locations configured");

  if (allOffices.length > 1 && !officeLocationId) {
    throw new Error("Please select your office location before checking in");
  }

  let requestedOffice = officeLocationId
    ? allOffices.find((o) => o.id === Number(officeLocationId))
    : (allOffices.length === 1 ? allOffices[0] : null);

  if (officeLocationId && !requestedOffice) {
    throw new Error("Invalid office location selected");
  }

  // GPS Accuracy Buffer:
  // Mobile devices inside concrete buildings or heritage sites can have GPS drift (e.g. ±30m to ±60m).
  // We apply an accuracy tolerance (capped at 100m) so employees are not penalized for device jitter.
  const accuracyBuffer = Math.min(Math.max(Number(accuracy) || 0, 0), 100);

  let office = requestedOffice;
  let distance = distanceMeters(lat, lng, office.latitude, office.longitude);
  let withinRange = distance <= (office.radiusMeters + accuracyBuffer);

  // Smart Multi-Location Fallback:
  // If the employee is outside the chosen office, but within range of ANY other company office
  // (e.g. employee stationed at HQ who accidentally had another office selected in dropdown),
  // auto-assign to the office where they are physically standing!
  if (!withinRange) {
    const matchedOffice = allOffices.find((o) => {
      const d = distanceMeters(lat, lng, o.latitude, o.longitude);
      return d <= (o.radiusMeters + accuracyBuffer);
    });
    if (matchedOffice) {
      office = matchedOffice;
      distance = distanceMeters(lat, lng, matchedOffice.latitude, matchedOffice.longitude);
      withinRange = true;
    }
  }

  // Idempotent per day guard
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const existing = await prisma.attendance.findFirst({
    where: { employeeId: Number(employeeId), checkInTime: { gte: startOfDay, lte: endOfDay } },
    include: { officeLocation: true },
  });
  if (existing) {
    return {
      attendance: existing,
      withinRange,
      distanceMeters: distance,
      alreadyCheckedIn: true,
      officeLocation: office,
    };
  }

  const attendance = await prisma.attendance.create({
    data: {
      employeeId: Number(employeeId),
      officeLocationId: office.id,
      checkInTime: new Date(),
      checkInLat: lat,
      checkInLng: lng,
      checkInAccuracyM: accuracy,
      checkInNote: note,
      distanceMeters: distance,
      status: withinRange ? "PRESENT" : "OUTSIDE_GEOFENCE",
    },
    include: { officeLocation: true },
  });

  return {
    attendance,
    withinRange,
    distanceMeters: distance,
    alreadyCheckedIn: false,
    officeLocation: office,
  };
}

async function checkOut({ attendanceId, lat, lng, accuracy, note }) {
  const attendance = await prisma.attendance.findUnique({ where: { id: Number(attendanceId) } });
  if (!attendance) throw new Error("Attendance record not found");

  // Idempotent, same reasoning as checkIn above — auto check-out via
  // geofencing can legitimately fire more than once for the same exit
  // (GPS jitter right on the boundary, the region re-triggering).
  if (attendance.checkOutTime) {
    return { attendance, alreadyCheckedOut: true };
  }

  const updated = await prisma.attendance.update({
    where: { id: Number(attendanceId) },
    data: {
      checkOutTime: new Date(),
      checkOutLat: lat,
      checkOutLng: lng,
      checkOutAccuracyM: accuracy,
      checkOutNote: note, // item 1
    },
  });
  return { attendance: updated, alreadyCheckedOut: false };
}

async function getAttendanceForEmployee(employeeId, { from, to } = {}) {
  const id = Number(employeeId);
  if (!employeeId || !Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid employee id provided: "${employeeId}"`);
  }

  // "to" needs to mean the END of that calendar day, not that exact
  // instant (midnight) — otherwise a same-day query like
  // from=2026-08-27&to=2026-08-27 (exactly what "give me today's
  // attendance" needs) excludes every real check-in, since those always
  // happen later in the day than midnight.
  let dateFilter;
  if (from && to) {
    const endOfTo = new Date(to);
    endOfTo.setHours(23, 59, 59, 999);
    dateFilter = { gte: new Date(from), lte: endOfTo };
  }

  return prisma.attendance.findMany({
    where: {
      employeeId: id,
      date: dateFilter,
    },
    orderBy: { date: "desc" },
  });
}

module.exports = { checkIn, checkOut, getAttendanceForEmployee };