const boardMeetingService = require("../services/boardMeetingService");

async function create(req, res) {
  try {
    const meeting = await boardMeetingService.createMeeting({ ...req.body, actingUser: req.user });
    res.status(201).json(meeting);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const meetings = await boardMeetingService.listMeetings(req.query);
    res.json(meetings);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const meeting = await boardMeetingService.getMeetingById(req.params.id);
    res.json(meeting);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function invite(req, res) {
  try {
    await boardMeetingService.assertCanManageMeeting(req.params.id, req.user);
    const result = await boardMeetingService.inviteAttendees(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const meeting = await boardMeetingService.updateMeeting(req.params.id, { ...req.body, actingUser: req.user });
    res.json(meeting);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function cancel(req, res) {
  try {
    const meeting = await boardMeetingService.cancelMeeting(req.params.id, req.user);
    res.json(meeting);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function rsvp(req, res) {
  try {
    const { rsvpStatus, excuseReason } = req.body;
    const result = await boardMeetingService.respondToInvitation({
      boardMeetingId: req.params.id,
      boardMemberId: req.user.boardMemberId,
      rsvpStatus,
      excuseReason,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function myInvitations(req, res) {
  try {
    const invitations = await boardMeetingService.getMyInvitations(req.user.boardMemberId);
    res.json(invitations);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, list, getOne, update, cancel, invite, rsvp, myInvitations };