const staffMeetingService = require("../services/staffMeetingService");

async function create(req, res) {
  try {
    const meeting = await staffMeetingService.createStaffMeeting({
      actingUser: req.user,
      data: req.body,
    });
    res.status(201).json(meeting);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const { status, timeframe } = req.query;
    const meetings = await staffMeetingService.listStaffMeetings({
      actingUser: req.user,
      status,
      timeframe,
    });
    res.json(meetings);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const meeting = await staffMeetingService.getStaffMeetingById({
      id: req.params.id,
      actingUser: req.user,
    });
    res.json(meeting);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const meeting = await staffMeetingService.updateStaffMeeting({
      id: req.params.id,
      actingUser: req.user,
      data: req.body,
    });
    res.json(meeting);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function cancel(req, res) {
  try {
    const meeting = await staffMeetingService.cancelStaffMeeting({
      id: req.params.id,
      actingUser: req.user,
      reason: req.body?.reason,
    });
    res.json(meeting);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function rsvp(req, res) {
  try {
    const { rsvpStatus, excuseReason } = req.body;
    const invitation = await staffMeetingService.rsvpStaffMeeting({
      id: req.params.id,
      actingUser: req.user,
      rsvpStatus,
      excuseReason,
    });
    res.json(invitation);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function toggleMandate(req, res) {
  try {
    const { employeeId } = req.params;
    const { canOrganize } = req.body;
    const result = await staffMeetingService.toggleMeetingMandate({
      employeeId,
      canOrganize,
      actingUser: req.user,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listOrganizers(req, res) {
  try {
    const organizers = await staffMeetingService.listMeetingOrganizers();
    res.json(organizers);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  create,
  list,
  getOne,
  update,
  cancel,
  rsvp,
  toggleMandate,
  listOrganizers,
};
