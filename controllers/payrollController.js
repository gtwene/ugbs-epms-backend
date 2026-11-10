const payrollService = require("../services/payrollService");

async function getCompensations(req, res) {
  try {
    const list = await payrollService.getEmployeeCompensations(req.query);
    res.json(list);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateCompensation(req, res) {
  try {
    const updated = await payrollService.updateEmployeeCompensation(req.params.employeeId, req.body);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function createRun(req, res) {
  try {
    const run = await payrollService.createPayrollRun({
      month: req.body.month,
      year: req.body.year,
      paymentDate: req.body.paymentDate,
      createdById: req.user.id,
      notes: req.body.notes,
    });
    res.status(201).json(run);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getRuns(req, res) {
  try {
    const runs = await payrollService.getPayrollRuns(req.query);
    res.json(runs);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getRun(req, res) {
  try {
    const run = await payrollService.getPayrollRunById(req.params.id);
    res.json(run);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function updateItem(req, res) {
  try {
    const updated = await payrollService.updatePayrollItem(req.params.itemId, req.body);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function submitRun(req, res) {
  try {
    const run = await payrollService.submitPayrollRun(req.params.id, req.user.id);
    res.json(run);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function approveRun(req, res) {
  try {
    const run = await payrollService.approvePayrollRun(req.params.id, req.user.id);
    res.json(run);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function rejectRun(req, res) {
  try {
    const run = await payrollService.rejectPayrollRun(req.params.id, req.user.id, req.body.reason);
    res.json(run);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function markPaid(req, res) {
  try {
    const run = await payrollService.markPayrollPaid(req.params.id);
    res.json(run);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function generateVoucher(req, res) {
  try {
    const voucher = await payrollService.generateVoucherForPayroll(req.params.id, req.user.id);
    res.status(201).json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function exportBank(req, res) {
  try {
    const data = await payrollService.exportBankSchedule(req.params.id);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function exportTax(req, res) {
  try {
    const data = await payrollService.exportTaxSchedule(req.params.id);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function exportSsnit(req, res) {
  try {
    const data = await payrollService.exportSsnitSchedule(req.params.id);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deleteRun(req, res) {
  try {
    const result = await payrollService.deletePayrollRun(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  getCompensations,
  updateCompensation,
  createRun,
  getRuns,
  getRun,
  updateItem,
  submitRun,
  approveRun,
  rejectRun,
  markPaid,
  generateVoucher,
  exportBank,
  exportTax,
  exportSsnit,
  deleteRun,
};
