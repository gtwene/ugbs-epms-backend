const express = require("express");
const router = express.Router();
const minutesController = require("../controllers/minutesController");
const { authenticate, requirePermission, requireBoardOversight } = require("../middleware/auth");
const upload = require("../middleware/upload");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post(
  "/",
  validate("createMinutesDraft"),
  minutesController.createDraft
);
router.put(
  "/:id",
  validate("editMinutesDraft"),
  minutesController.editDraft
);
router.post("/:id/document", upload.single("file"), minutesController.uploadDocument); // item 7
router.get(
  "/meeting/:boardMeetingId",
  requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  minutesController.getForMeeting
);
router.post(
  "/:id/submit",
  validate("submitMinutes"),
  minutesController.submit
);

module.exports = router;