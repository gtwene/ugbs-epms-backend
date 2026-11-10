const express = require("express");
const router = express.Router();
const payrollController = require("../controllers/payrollController");
const { authenticate, requireRoleOrPermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

// Compensation profiles management
router.get(
  "/compensation",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.manage"),
  payrollController.getCompensations
);

router.put(
  "/compensation/:employeeId",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payroll.manage"),
  validate("updateCompensation"),
  payrollController.updateCompensation
);

// Batch Payroll Runs
router.get(
  "/runs",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.view"),
  payrollController.getRuns
);

router.post(
  "/runs",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payroll.manage"),
  validate("createPayrollRun"),
  payrollController.createRun
);

router.get(
  "/runs/:id",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.view"),
  payrollController.getRun
);

router.delete(
  "/runs/:id",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payroll.manage"),
  payrollController.deleteRun
);

// Line item edit (DRAFT only)
router.put(
  "/runs/items/:itemId",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payroll.manage"),
  validate("updatePayrollItem"),
  payrollController.updateItem
);

// Workflow transitions
router.post(
  "/runs/:id/submit",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "SUPER_ADMIN"], "payroll.manage"),
  payrollController.submitRun
);

router.post(
  "/runs/:id/approve",
  requireRoleOrPermission(["CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.approve"),
  payrollController.approveRun
);

router.post(
  "/runs/:id/reject",
  requireRoleOrPermission(["CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.approve"),
  payrollController.rejectRun
);

router.post(
  "/runs/:id/mark-paid",
  requireRoleOrPermission(["ACCOUNTANT", "SUPER_ADMIN"], "payroll.manage"),
  payrollController.markPaid
);

// Payment Voucher integration
router.post(
  "/runs/:id/generate-voucher",
  requireRoleOrPermission(["ACCOUNTANT", "SUPER_ADMIN"], "payroll.manage"),
  payrollController.generateVoucher
);

// Schedules / Reporting
router.get(
  "/runs/:id/export/bank",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.view"),
  payrollController.exportBank
);

router.get(
  "/runs/:id/export/tax",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.view"),
  payrollController.exportTax
);

router.get(
  "/runs/:id/export/ssnit",
  requireRoleOrPermission(["ACCOUNTANT", "HR", "CEO", "DEPUTY_CEO", "SUPER_ADMIN"], "payroll.view"),
  payrollController.exportSsnit
);

module.exports = router;
