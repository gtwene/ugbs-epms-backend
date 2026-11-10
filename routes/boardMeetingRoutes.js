const express = require("express");
const router = express.Router();
const boardMeetingController = require("../controllers/boardMeetingController");
const meetingAttendanceController = require("../controllers/meetingAttendanceController");
const { authenticate, requirePermission, requireBoardMember, requireBoardOversight } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post(
  "/",
  validate("createBoardMeeting"),
  boardMeetingController.create
);
router.get("/", requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), boardMeetingController.list);

// A board member's own invitations — must come before "/:id" so "me" isn't
// parsed as a meeting id.
router.get("/me/invitations", requireBoardMember, boardMeetingController.myInvitations);

router.get("/:id", requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), boardMeetingController.getOne);

router.put(
  "/:id",
  validate("updateBoardMeeting"),
  boardMeetingController.update
);
router.post(
  "/:id/cancel",
  boardMeetingController.cancel
);

router.post(
  "/:id/invite",
  boardMeetingController.invite
);
router.post(
  "/:id/rsvp",
  requireBoardMember,
  validate("rsvpMeeting"),
  boardMeetingController.rsvp
);

router.post(
  "/:id/checkin",
  requireBoardMember,
  validate("meetingCheckIn"),
  meetingAttendanceController.checkIn
);
router.get(
  "/:id/attendance",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  meetingAttendanceController.getAttendance
);
router.get(
  "/:id/quorum",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  meetingAttendanceController.getQuorum
);

module.exports = router;