const express = require("express");
const router = express.Router();
const procurementController = require("../controllers/procurementController");
const { authenticate, requirePermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);
router.use((req, res, next) => {
  if (!Number.isInteger(Number(req.user.id)) || Number(req.user.id) <= 0) {
    return res.status(403).json({ error: "Procurement is available to employee accounts only." });
  }
  return next();
});

router.get("/", procurementController.list);
router.post("/", validate("createProcurementRequest"), procurementController.create);

router.get("/suppliers", requirePermission("procurement.manage"), procurementController.listSuppliers);
router.post(
  "/suppliers",
  requirePermission("procurement.manage"),
  validate("upsertProcurementSupplier"),
  procurementController.upsertSupplier
);
router.post(
  "/:id/quotations",
  requirePermission("procurement.manage"),
  validate("upsertSupplierQuotation"),
  procurementController.upsertQuotation
);
router.post(
  "/:id/award",
  requirePermission("procurement.manage"),
  validate("awardProcurementRequest"),
  procurementController.award
);
router.post(
  "/:id/delivery",
  requirePermission("procurement.manage"),
  validate("recordProcurementDelivery"),
  procurementController.recordDelivery
);
router.post("/:id/complete", requirePermission("procurement.manage"), procurementController.complete);

router.post(
  "/:id/voucher",
  requirePermission("vouchers.create"),
  validate("createProcurementVoucher"),
  procurementController.createVoucher
);

module.exports = router;
