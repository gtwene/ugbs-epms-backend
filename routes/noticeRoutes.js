const express = require("express");
const router = express.Router();
const noticeController = require("../controllers/noticeController");
const { authenticate } = require("../middleware/auth");
const upload = require("../middleware/upload");
const { validate } = require("../middleware/validate");

router.use(authenticate);

// Posting is permission-gated per scope inside the service —
// notices.staff.create / notices.board.create are separate keys, so who
// can post to which board is independently delegable.
router.post("/", validate("createNotice"), noticeController.create);
router.put("/:id", validate("updateNotice"), noticeController.update);
router.post("/:id/attachment", upload.single("file"), noticeController.uploadAttachment);
router.post("/:id/submit", validate("submitNotice"), noticeController.submit);

// Approving/declining isn't permission-gated by role — it's whoever that
// specific notice was sent to (checked in the service).
router.post("/:id/approve", noticeController.approve);
router.post("/:id/decline", noticeController.decline);

// Pin/unpin and delete: the notice's own author, or an admin
// (notices.manage.all) — checked in the service.
router.post("/:id/pin", noticeController.togglePin);
router.delete("/:id", noticeController.remove);

router.get("/", noticeController.listPublished);
router.get("/mine", noticeController.listMine);
router.get("/:id", noticeController.getOne);

module.exports = router;