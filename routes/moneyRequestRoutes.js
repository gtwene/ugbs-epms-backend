const express = require("express");
const router = express.Router();
const moneyRequestController = require("../controllers/moneyRequestController");
const { authenticate, requirePermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const upload = require("../middleware/upload");

router.use(authenticate);

// Any employee can ask for money — no permission gate on creating one.
router.post("/", validate("createMoneyRequest"), moneyRequestController.create);
router.get("/mine", moneyRequestController.listMine);
router.post("/:id/attachments", upload.single("file"), moneyRequestController.uploadAttachment);

// Reviewing/actioning requests is limited to whoever can also create
// vouchers (the Accountant) — same permission, since converting a
// request IS creating a voucher.
router.get("/pending", requirePermission("vouchers.create"), moneyRequestController.listPending);
router.post("/:id/decline", requirePermission("vouchers.create"), validate("declineMoneyRequest"), moneyRequestController.decline);
router.post("/:id/convert", requirePermission("vouchers.create"), validate("convertMoneyRequest"), moneyRequestController.convert);

module.exports = router;