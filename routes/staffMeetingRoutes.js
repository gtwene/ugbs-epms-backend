const express = require("express");
const router = express.Router();
const staffMeetingController = require("../controllers/staffMeetingController");
const { authenticate, requireRole } = require("../middleware/auth");

router.use(authenticate);

// List meetings (filtered by user access)
router.get("/", staffMeetingController.list);

// List authorized meeting organizers (Super Admin and staff oversight)
router.get("/organizers", staffMeetingController.listOrganizers);

// Super Admin toggle mandate for an individual employee
router.post("/mandate/:employeeId", requireRole("SUPER_ADMIN"), staffMeetingController.toggleMandate);

// Schedule a staff meeting (permission or mandate verified in service)
router.post("/", staffMeetingController.create);

// Get meeting details and participant roster
router.get("/:id", staffMeetingController.getOne);

// Update a meeting
router.put("/:id", staffMeetingController.update);

// Cancel meeting (cleans up Daily.co room)
router.post("/:id/cancel", staffMeetingController.cancel);
router.delete("/:id", staffMeetingController.cancel);

// RSVP to a meeting
router.post("/:id/rsvp", staffMeetingController.rsvp);

module.exports = router;
