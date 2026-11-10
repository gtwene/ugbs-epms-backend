const meetingAttendanceService = require("../services/meetingAttendanceService");

async function checkIn(req, res) {
  try {
    const { lat, lng, accuracy, virtual } = req.body;
    const result = await meetingAttendanceService.checkIn({
      boardMeetingId: req.params.id,
      boardMemberId: req.user.boardMemberId,
      lat,
      lng,
      accuracy,
      virtual,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getAttendance(req, res) {
  try {
    const result = await meetingAttendanceService.getAttendanceForMeeting(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getQuorum(req, res) {
  try {
    const result = await meetingAttendanceService.getQuorumStatus(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { checkIn, getAttendance, getQuorum };