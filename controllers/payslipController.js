const payslipService = require("../services/payslipService");

function hasStaffPayslipManagementAccess(user) {
  return (
    user.role === "SUPER_ADMIN" ||
    user.role === "ACCOUNTANT" ||
    user.role === "HR" ||
    (user.permissions || []).includes("payslips.manage") ||
    (user.permissions || []).includes("payslips.create")
  );
}

function hasHROversight(user) {
  return (
    user.role === "SUPER_ADMIN" ||
    user.role === "HR" ||
    user.role === "CEO" ||
    user.role === "DEPUTY_CEO" ||
    user.role === "ACCOUNTANT" ||
    (user.permissions || []).includes("payslips.manage") ||
    (user.permissions || []).includes("payslips.view.all")
  );
}

async function create(req, res) {
  try {
    const payslip = await payslipService.createPayslip({
      createdById: req.user.id,
      data: req.body,
    });
    res.status(201).json(payslip);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const payslip = await payslipService.updatePayslip(req.params.id, req.body);
    res.json(payslip);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function issue(req, res) {
  try {
    const payslip = await payslipService.issuePayslip(req.params.id);
    res.json(payslip);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    const result = await payslipService.deletePayslip(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const payslip = await payslipService.getPayslipById(req.params.id);
    // Any employee can view their own payslip; HR/Accountant/Admin can view any
    const isOwner = payslip.employeeId === req.user.id;
    if (!isOwner && !hasHROversight(req.user)) {
      return res.status(403).json({ error: "Access denied: you can only view your own payslips" });
    }
    res.json(payslip);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    // If not HR/Accountant/Admin, staff can only list their own payslips
    const filter = { ...req.query };
    if (!hasHROversight(req.user)) {
      filter.employeeId = req.user.id;
      filter.status = "ISSUED"; // staff only see issued slips, not drafts
    }
    const payslips = await payslipService.listPayslips(filter);
    res.json(payslips);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listMy(req, res) {
  try {
    const payslips = await payslipService.listPayslips({
      employeeId: req.user.id,
      status: "ISSUED",
      month: req.query.month,
    });
    res.json(payslips);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  create,
  update,
  issue,
  remove,
  getOne,
  list,
  listMy,
};
