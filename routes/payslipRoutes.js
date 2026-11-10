const express = require("express");
const router = express.Router();
const payslipController = require("../controllers/payslipController");
const { authenticate, requireRoleOrPermission } = require("../middleware/auth");
const { requireFinancial2FA } = require("../middleware/requireFinancial2FA");
const { validate } = require("../middleware/validate");

router.use(authenticate);
router.use(requireFinancial2FA);

// Self-service: staff view their own issued payslips
router.get("/my", payslipController.listMy);

// Management: Accountant, HR, Super Admin can create, edit, issue, delete
router.post(
  "/",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payslips.create"),
  validate("createPayslip"),
  payslipController.create
);

router.put(
  "/:id",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payslips.create"),
  validate("updatePayslip"),
  payslipController.update
);

router.post(
  "/:id/issue",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payslips.create"),
  payslipController.issue
);

router.delete(
  "/:id",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payslips.create"),
  payslipController.remove
);

// Detail view: Owner, Accountant, HR, Super Admin can view
router.get("/:id", payslipController.getOne);

// List view: Filterable list (staff automatically scoped to own issued slips)
router.get("/", payslipController.list);

module.exports = router;
