const express = require("express");
const router = express.Router();
const voucherController = require("../controllers/voucherController");
const { authenticate, requirePermission } = require("../middleware/auth");
const { requireFinancial2FA } = require("../middleware/requireFinancial2FA");
const { validate } = require("../middleware/validate");

router.use(authenticate);
router.use(requireFinancial2FA);

// Creating/editing a voucher is limited to whoever holds vouchers.create
// (delegate this to your ACCOUNTANT role in Roles & Permissions) — same
// pattern as every other permission-gated action in this app.
router.post("/", requirePermission("vouchers.create"), validate("createVoucher"), voucherController.create);
router.patch(
  "/batch-classification",
  requirePermission("vouchers.create"),
  validate("batchUpdateVoucherClassification"),
  voucherController.batchUpdateClassification
);
router.patch(
  "/:id/classification",
  requirePermission("vouchers.create"),
  validate("updateVoucherClassification"),
  voucherController.updateClassification
);
router.put("/:id", requirePermission("vouchers.create"), validate("updateVoucher"), voucherController.update);
router.delete("/:id", requirePermission("vouchers.create"), voucherController.remove);
router.post(
  "/:id/line-items",
  requirePermission("vouchers.create"),
  validate("addVoucherLineItem"),
  voucherController.addLineItem
);
router.delete("/:id/line-items/:lineItemId", requirePermission("vouchers.create"), voucherController.removeLineItem);
router.post("/:id/submit", requirePermission("vouchers.create"), validate("submitVoucher"), voucherController.submit);

// Authorising/approving/declining isn't permission-gated by role at
// all — it's whoever that specific voucher was sent to at that stage
// (checked in the service), same as a task's designated approver.
router.post("/:id/authorise", validate("authoriseVoucher"), voucherController.authorise);
router.post("/:id/approve", validate("approveVoucher"), voucherController.approve);
router.post("/:id/decline", voucherController.decline);

router.get("/", voucherController.list);
router.get("/:id", voucherController.getOne);

module.exports = router;