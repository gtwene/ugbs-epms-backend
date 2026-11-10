const attendanceService = require("../services/attendanceService");

async function checkIn(req, res) {
  try {
    const { officeLocationId, lat, lng, accuracy, note } = req.body;
    const result = await attendanceService.checkIn({
      employeeId: req.user.id,
      officeLocationId,
      lat,
      lng,
      accuracy,
      note,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function checkOut(req, res) {
  try {
    const { attendanceId, lat, lng, accuracy, note } = req.body;
    const result = await attendanceService.checkOut({ attendanceId, lat, lng, accuracy, note });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function myAttendance(req, res) {
  try {
    const result = await attendanceService.getAttendanceForEmployee(req.user.id, req.query);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// Employee detail page: an admin/supervisor viewing someone else's raw
// attendance history — access is gated by requireSupervisorOf on the route,
// same as the aggregated /reports/attendance/:employeeId endpoint.
async function attendanceForEmployee(req, res) {
  try {
    const result = await attendanceService.getAttendanceForEmployee(req.params.employeeId, req.query);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { checkIn, checkOut, myAttendance, attendanceForEmployee };