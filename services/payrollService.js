const prisma = require("../config/prisma");
const { calculateGhanaPAYE } = require("../utils/payeCalculator");
const voucherService = require("./voucherService");
const notificationService = require("./notificationService");

const RUN_INCLUDE = {
  createdBy: { select: { id: true, firstName: true, lastName: true, email: true } },
  approvedBy: { select: { id: true, firstName: true, lastName: true, email: true } },
  voucher: {
    select: {
      id: true,
      pvNumber: true,
      status: true,
      totalAmount: true,
    },
  },
  items: {
    include: {
      employee: {
        select: {
          id: true,
          staffId: true,
          firstName: true,
          lastName: true,
          position: true,
          department: { select: { id: true, name: true } },
          bankName: true,
          bankBranch: true,
          bankAccountNumber: true,
          ssnitNumber: true,
          tinNumber: true,
        },
      },
    },
    orderBy: { employeeName: "asc" },
  },
};

/**
 * Computes individual payroll figures based on compensation items.
 */
function computeItemFigures(base, transport, housing, other, manualTax = null) {
  const baseSalary = Math.round((Number(base) || 0) * 100) / 100;
  const transportAllowance = Math.round((Number(transport) || 0) * 100) / 100;
  const housingAllowance = Math.round((Number(housing) || 0) * 100) / 100;
  const otherAllowances = Math.round((Number(other) || 0) * 100) / 100;
  const totalAllowances = Math.round((transportAllowance + housingAllowance + otherAllowances) * 100) / 100;

  const consoSal = Math.round((baseSalary + totalAllowances) * 100) / 100;
  const ssf5_5 = Math.round(baseSalary * 0.055 * 100) / 100;
  const taxableSal = Math.max(0, Math.round((consoSal - ssf5_5) * 100) / 100);

  const taxDed = manualTax !== null && manualTax !== undefined
    ? Math.round(Number(manualTax) * 100) / 100
    : calculateGhanaPAYE(taxableSal).tax;

  const grossSal = consoSal;
  const netSal = Math.round((grossSal - ssf5_5 - taxDed) * 100) / 100;
  const ssf13_0 = Math.round(baseSalary * 0.13 * 100) / 100;
  const ssf18_5 = Math.round((ssf5_5 + ssf13_0) * 100) / 100;

  return {
    baseSalary,
    transportAllowance,
    housingAllowance,
    otherAllowances,
    consoSal,
    ssf5_5,
    taxableSal,
    taxDed,
    grossSal,
    netSal,
    ssf13_0,
    ssf18_5,
  };
}

/**
 * Aggregates totals from an array of item records.
 */
function aggregateRunTotals(items) {
  return items.reduce(
    (acc, it) => {
      acc.totalBasic = Math.round((acc.totalBasic + it.baseSalary) * 100) / 100;
      acc.totalAllowances =
        Math.round((acc.totalAllowances + (it.transportAllowance + it.housingAllowance + it.otherAllowances)) * 100) / 100;
      acc.totalGross = Math.round((acc.totalGross + it.grossSal) * 100) / 100;
      acc.totalTaxable = Math.round((acc.totalTaxable + it.taxableSal) * 100) / 100;
      acc.totalPayeTax = Math.round((acc.totalPayeTax + it.taxDed) * 100) / 100;
      acc.totalSsfEmployee = Math.round((acc.totalSsfEmployee + it.ssf5_5) * 100) / 100;
      acc.totalSsfEmployer = Math.round((acc.totalSsfEmployer + it.ssf13_0) * 100) / 100;
      acc.totalSsf = Math.round((acc.totalSsf + it.ssf18_5) * 100) / 100;
      acc.totalNet = Math.round((acc.totalNet + it.netSal) * 100) / 100;
      return acc;
    },
    {
      totalEmployees: items.length,
      totalBasic: 0,
      totalAllowances: 0,
      totalGross: 0,
      totalTaxable: 0,
      totalPayeTax: 0,
      totalSsfEmployee: 0,
      totalSsfEmployer: 0,
      totalSsf: 0,
      totalNet: 0,
    }
  );
}

/**
 * Get employee compensation list.
 */
async function getEmployeeCompensations({ search, departmentId, active } = {}) {
  const where = {};
  if (active !== undefined && active !== null) {
    where.active = String(active) === "true";
  }
  if (departmentId) {
    where.departmentId = Number(departmentId);
  }
  if (search && search.trim()) {
    const q = search.trim();
    where.OR = [
      { firstName: { contains: q } },
      { lastName: { contains: q } },
      { staffId: { contains: q } },
      { email: { contains: q } },
    ];
  }

  return prisma.employee.findMany({
    where,
    select: {
      id: true,
      staffId: true,
      firstName: true,
      lastName: true,
      email: true,
      position: true,
      active: true,
      department: { select: { id: true, name: true } },
      baseSalary: true,
      transportAllowance: true,
      housingAllowance: true,
      otherAllowances: true,
      ssnitNumber: true,
      tinNumber: true,
      bankName: true,
      bankBranch: true,
      bankAccountNumber: true,
    },
    orderBy: { firstName: "asc" },
  });
}

/**
 * Update employee compensation profile.
 */
async function updateEmployeeCompensation(employeeId, data) {
  const employee = await prisma.employee.findUnique({ where: { id: Number(employeeId) } });
  if (!employee) throw new Error("Employee not found");

  return prisma.employee.update({
    where: { id: Number(employeeId) },
    data: {
      baseSalary: data.baseSalary !== undefined ? Number(data.baseSalary) : undefined,
      transportAllowance: data.transportAllowance !== undefined ? Number(data.transportAllowance) : undefined,
      housingAllowance: data.housingAllowance !== undefined ? Number(data.housingAllowance) : undefined,
      otherAllowances: data.otherAllowances !== undefined ? Number(data.otherAllowances) : undefined,
      ssnitNumber: data.ssnitNumber !== undefined ? (data.ssnitNumber ? String(data.ssnitNumber).trim() : null) : undefined,
      tinNumber: data.tinNumber !== undefined ? (data.tinNumber ? String(data.tinNumber).trim() : null) : undefined,
      bankName: data.bankName !== undefined ? (data.bankName ? String(data.bankName).trim() : null) : undefined,
      bankBranch: data.bankBranch !== undefined ? (data.bankBranch ? String(data.bankBranch).trim() : null) : undefined,
      bankAccountNumber: data.bankAccountNumber !== undefined ? (data.bankAccountNumber ? String(data.bankAccountNumber).trim() : null) : undefined,
    },
  });
}

/**
 * Create a new batch payroll run for a month and year.
 */
async function createPayrollRun({ month, year, paymentDate, createdById, notes }) {
  const existing = await prisma.payrollRun.findUnique({
    where: { month_year: { month, year: Number(year) } },
  });
  if (existing) {
    throw new Error(`A payroll run for ${month} ${year} already exists (ID: #${existing.id}, Status: ${existing.status})`);
  }

  // Fetch all active employees
  const employees = await prisma.employee.findMany({
    where: { active: true },
    include: { department: true },
    orderBy: { firstName: "asc" },
  });

  if (!employees.length) {
    throw new Error("No active employees found to generate payroll for");
  }

  const pDate = new Date(paymentDate);

  // Compute payroll items for all active employees
  const itemInputs = employees.map((emp) => {
    const figures = computeItemFigures(
      emp.baseSalary || 0,
      emp.transportAllowance || 0,
      emp.housingAllowance || 0,
      emp.otherAllowances || 0
    );

    const employeeName = `${emp.firstName} ${emp.lastName}`.trim();
    const designation = emp.position || "Staff";
    const departmentName = emp.department?.name || "General";

    return {
      employeeId: emp.id,
      employeeName,
      employeeNumber: emp.staffId || `GTDC-${emp.id}`,
      designation,
      department: departmentName,
      bankName: emp.bankName,
      bankBranch: emp.bankBranch,
      bankAccountNumber: emp.bankAccountNumber,
      ssnitNumber: emp.ssnitNumber,
      tinNumber: emp.tinNumber,
      ...figures,
    };
  });

  const totals = aggregateRunTotals(itemInputs);

  // Create draft payroll run and insert line items with linked payslips
  let payrollRun;
  try {
    payrollRun = await prisma.payrollRun.create({
      data: {
        month,
        year: Number(year),
        paymentDate: pDate,
        status: "DRAFT",
        createdById: Number(createdById),
        notes,
        ...totals,
      },
    });

    // 1. Bulk insert all payroll items in a single query
    const itemsData = itemInputs.map((it) => ({
      payrollRunId: payrollRun.id,
      employeeId: it.employeeId,
      employeeName: it.employeeName,
      employeeNumber: it.employeeNumber,
      designation: it.designation,
      department: it.department,
      bankName: it.bankName,
      bankBranch: it.bankBranch,
      bankAccountNumber: it.bankAccountNumber,
      ssnitNumber: it.ssnitNumber,
      tinNumber: it.tinNumber,
      baseSalary: it.baseSalary,
      transportAllowance: it.transportAllowance,
      housingAllowance: it.housingAllowance,
      otherAllowances: it.otherAllowances,
      consoSal: it.consoSal,
      ssf5_5: it.ssf5_5,
      taxableSal: it.taxableSal,
      taxDed: it.taxDed,
      grossSal: it.grossSal,
      netSal: it.netSal,
      ssf13_0: it.ssf13_0,
      ssf18_5: it.ssf18_5,
    }));

    await prisma.payrollItem.createMany({ data: itemsData });

    // 2. Fetch created items to get generated IDs for linking payslips
    const createdItems = await prisma.payrollItem.findMany({
      where: { payrollRunId: payrollRun.id },
      select: { id: true, employeeId: true },
    });

    const itemMap = new Map();
    for (const it of itemInputs) {
      itemMap.set(it.employeeId, it);
    }

    // 3. Bulk insert corresponding draft payslips in a single query
    const payslipsData = createdItems.map((ci) => {
      const it = itemMap.get(ci.employeeId);
      return {
        employeeId: ci.employeeId,
        payrollRunId: payrollRun.id,
        payrollItemId: ci.id,
        createdById: Number(createdById),
        employeeName: it.employeeName,
        employeeNumber: it.employeeNumber,
        designation: it.designation,
        department: it.department,
        location: "Accra, Head Office",
        month: `${month} ${year}`,
        paymentDate: pDate,
        baseSalary: it.baseSalary,
        otherAllow: Math.round((it.transportAllowance + it.housingAllowance + it.otherAllowances) * 100) / 100,
        consoSal: it.consoSal,
        ssf5_5: it.ssf5_5,
        taxableSal: it.taxableSal,
        taxDed: it.taxDed,
        grossSal: it.grossSal,
        netSal: it.netSal,
        ssf13_0: it.ssf13_0,
        ssf18_5: it.ssf18_5,
        status: "DRAFT",
      };
    });

    await prisma.payslip.createMany({ data: payslipsData });

    return prisma.payrollRun.findUnique({
      where: { id: payrollRun.id },
      include: RUN_INCLUDE,
    });
  } catch (err) {
    if (payrollRun?.id) {
      // Clean up orphaned records if creation failed
      await prisma.payslip.deleteMany({ where: { payrollRunId: payrollRun.id } }).catch(() => {});
      await prisma.payrollItem.deleteMany({ where: { payrollRunId: payrollRun.id } }).catch(() => {});
      await prisma.payrollRun.delete({ where: { id: payrollRun.id } }).catch(() => {});
    }
    throw err;
  }
}

/**
 * List all payroll runs.
 */
async function getPayrollRuns({ year, status } = {}) {
  const where = {};
  if (year) where.year = Number(year);
  if (status) where.status = status;

  return prisma.payrollRun.findMany({
    where,
    include: {
      createdBy: { select: { id: true, firstName: true, lastName: true } },
      approvedBy: { select: { id: true, firstName: true, lastName: true } },
      voucher: { select: { id: true, pvNumber: true, status: true, totalAmount: true } },
      _count: { select: { items: true, payslips: true } },
    },
    orderBy: [{ year: "desc" }, { id: "desc" }],
  });
}

/**
 * Get single payroll run with items and figures.
 */
async function getPayrollRunById(id) {
  const run = await prisma.payrollRun.findUnique({
    where: { id: Number(id) },
    include: RUN_INCLUDE,
  });
  if (!run) throw new Error("Payroll run not found");
  return run;
}

/**
 * Update an individual payroll line item (only in DRAFT status).
 */
async function updatePayrollItem(itemId, data) {
  const item = await prisma.payrollItem.findUnique({
    where: { id: Number(itemId) },
    include: { payrollRun: true, payslip: true },
  });

  if (!item) throw new Error("Payroll item not found");
  if (item.payrollRun.status !== "DRAFT") {
    throw new Error("Cannot edit items of a payroll run that is not in DRAFT status");
  }

  const base = data.baseSalary !== undefined ? data.baseSalary : item.baseSalary;
  const transport = data.transportAllowance !== undefined ? data.transportAllowance : item.transportAllowance;
  const housing = data.housingAllowance !== undefined ? data.housingAllowance : item.housingAllowance;
  const other = data.otherAllowances !== undefined ? data.otherAllowances : item.otherAllowances;
  const manualTax = data.taxDed !== undefined ? data.taxDed : (data.useAutoTax ? null : item.taxDed);

  const figures = computeItemFigures(base, transport, housing, other, manualTax);

  return prisma.$transaction(async (tx) => {
    // 1. Update line item
    const updatedItem = await tx.payrollItem.update({
      where: { id: Number(itemId) },
      data: {
        ...figures,
      },
    });

    // 2. Sync to linked payslip
    if (item.payslip) {
      await tx.payslip.update({
        where: { id: item.payslip.id },
        data: {
          baseSalary: figures.baseSalary,
          otherAllow: Math.round((figures.transportAllowance + figures.housingAllowance + figures.otherAllowances) * 100) / 100,
          consoSal: figures.consoSal,
          ssf5_5: figures.ssf5_5,
          taxableSal: figures.taxableSal,
          taxDed: figures.taxDed,
          grossSal: figures.grossSal,
          netSal: figures.netSal,
          ssf13_0: figures.ssf13_0,
          ssf18_5: figures.ssf18_5,
        },
      });
    }

    // 3. Recalculate run totals
    const allRunItems = await tx.payrollItem.findMany({
      where: { payrollRunId: item.payrollRunId },
    });
    const newTotals = aggregateRunTotals(allRunItems);

    await tx.payrollRun.update({
      where: { id: item.payrollRunId },
      data: newTotals,
    });

    return updatedItem;
  });
}

/**
 * Submit payroll run for CEO / Management approval.
 */
async function submitPayrollRun(runId, actorId) {
  const run = await prisma.payrollRun.findUnique({
    where: { id: Number(runId) },
    include: { createdBy: true },
  });

  if (!run) throw new Error("Payroll run not found");
  if (run.status !== "DRAFT" && run.status !== "REJECTED") {
    throw new Error(`Cannot submit payroll run with status ${run.status}`);
  }

  const updated = await prisma.payrollRun.update({
    where: { id: run.id },
    data: {
      status: "PENDING_APPROVAL",
      rejectionReason: null,
    },
    include: RUN_INCLUDE,
  });

  // Notify CEO and DEPUTY_CEO
  const approvers = await prisma.employee.findMany({
    where: { role: { in: ["CEO", "DEPUTY_CEO", "SUPER_ADMIN"] }, active: true },
  });

  for (const approver of approvers) {
    await notificationService.notify(
      approver.id,
      "Payroll Awaiting Approval",
      `Payroll for ${run.month} ${run.year} (Total Net: GHS ${run.totalNet.toLocaleString()}) has been submitted for your review and approval.`
    ).catch(() => {});
  }

  return updated;
}

/**
 * Approve payroll run (by CEO, Deputy CEO, Super Admin).
 * Automatically issues all linked payslips and notifies employees.
 */
async function approvePayrollRun(runId, approverId) {
  const run = await prisma.payrollRun.findUnique({
    where: { id: Number(runId) },
    include: { items: true },
  });

  if (!run) throw new Error("Payroll run not found");
  if (run.status !== "PENDING_APPROVAL" && run.status !== "DRAFT") {
    throw new Error(`Cannot approve payroll run with status ${run.status}`);
  }

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    // 1. Mark run as approved
    const r = await tx.payrollRun.update({
      where: { id: run.id },
      data: {
        status: "APPROVED",
        approvedById: Number(approverId),
        approvedAt: now,
      },
      include: RUN_INCLUDE,
    });

    // 2. Mark all linked payslips as ISSUED
    await tx.payslip.updateMany({
      where: { payrollRunId: run.id },
      data: {
        status: "ISSUED",
        issuedAt: now,
      },
    });

    return r;
  });

  // 3. Notify each employee that payslip is issued
  for (const it of run.items) {
    await notificationService.notify(
      it.employeeId,
      "Payslip Issued",
      `Your official payslip for ${run.month} ${run.year} has been issued and is now accessible in your EPMS portal.`
    ).catch(() => {});
  }

  return updated;
}

/**
 * Reject payroll run back to DRAFT or REJECTED.
 */
async function rejectPayrollRun(runId, approverId, reason) {
  const run = await prisma.payrollRun.findUnique({ where: { id: Number(runId) } });
  if (!run) throw new Error("Payroll run not found");

  const updated = await prisma.payrollRun.update({
    where: { id: run.id },
    data: {
      status: "REJECTED",
      rejectionReason: reason || "Payroll run was rejected by approver",
      approvedById: null,
      approvedAt: null,
    },
    include: RUN_INCLUDE,
  });

  // Notify creator
  await notificationService.notify(
    run.createdById,
    "Payroll Run Returned / Rejected",
    `The payroll run for ${run.month} ${run.year} was rejected: ${reason || "No reason given."}`
  ).catch(() => {});

  return updated;
}

/**
 * Mark payroll run as PAID.
 */
async function markPayrollPaid(runId) {
  const run = await prisma.payrollRun.findUnique({ where: { id: Number(runId) } });
  if (!run) throw new Error("Payroll run not found");

  return prisma.payrollRun.update({
    where: { id: run.id },
    data: { status: "PAID" },
    include: RUN_INCLUDE,
  });
}

/**
 * Generate a Payment Voucher for the approved payroll run.
 */
async function generateVoucherForPayroll(runId, actorId) {
  const run = await prisma.payrollRun.findUnique({
    where: { id: Number(runId) },
    include: { voucher: true },
  });

  if (!run) throw new Error("Payroll run not found");
  if (run.voucherId) {
    throw new Error(`A payment voucher (PV #${run.voucher?.pvNumber}) is already linked to this payroll run`);
  }

  const lineItems = [
    {
      description: `Net Staff Salaries for ${run.month} ${run.year} (${run.totalEmployees} staff)`,
      amount: run.totalNet,
    },
    {
      description: `SSNIT Tier 1 & 2 Social Security Contribution (18.5%)`,
      amount: run.totalSsf,
    },
    {
      description: `GRA PAYE Withholding Tax Remittance`,
      amount: run.totalPayeTax,
    },
  ];

  const voucher = await voucherService.createVoucher({
    type: "TRANSFER",
    entryType: "DEBIT",
    date: run.paymentDate,
    payee: `GTDC Staff Payroll - ${run.month} ${run.year}`,
    details: `Official monthly staff compensation and statutory deductions for ${run.month} ${run.year}. Total Net: GHS ${run.totalNet.toLocaleString()}, SSNIT: GHS ${run.totalSsf.toLocaleString()}, GRA PAYE: GHS ${run.totalPayeTax.toLocaleString()}.`,
    preparedById: Number(actorId),
    lineItems,
  });

  // Link to payroll run
  await prisma.payrollRun.update({
    where: { id: run.id },
    data: { voucherId: voucher.id },
  });

  return voucher;
}

/**
 * Export structured Bank Schedule for bulk transfer.
 */
async function exportBankSchedule(runId) {
  const run = await getPayrollRunById(runId);

  return run.items.map((it) => ({
    staffId: it.employeeNumber,
    employeeName: it.employeeName,
    department: it.department || "General",
    bankName: it.bankName || "N/A",
    bankBranch: it.bankBranch || "N/A",
    accountNumber: it.bankAccountNumber || "N/A",
    netPayGHS: it.netSal,
  }));
}

/**
 * Export structured Ghana Revenue Authority (GRA) PAYE Tax Schedule.
 */
async function exportTaxSchedule(runId) {
  const run = await getPayrollRunById(runId);

  return run.items.map((it) => ({
    staffId: it.employeeNumber,
    employeeName: it.employeeName,
    tinOrGhanaCard: it.tinNumber || "N/A",
    basicSalary: it.baseSalary,
    totalAllowances: Math.round((it.transportAllowance + it.housingAllowance + it.otherAllowances) * 100) / 100,
    grossSalary: it.grossSal,
    ssfEmployeeDeduction: it.ssf5_5,
    taxableIncome: it.taxableSal,
    payeTaxDeducted: it.taxDed,
  }));
}

/**
 * Export structured SSNIT Tier 1 & Tier 2 Statutory Remittance Schedule.
 */
async function exportSsnitSchedule(runId) {
  const run = await getPayrollRunById(runId);

  return run.items.map((it) => ({
    staffId: it.employeeNumber,
    employeeName: it.employeeName,
    ssnitNumber: it.ssnitNumber || "N/A",
    basicSalary: it.baseSalary,
    tier1And2Employee5_5: it.ssf5_5,
    tier1And2Employer13_0: it.ssf13_0,
    totalSsnitRemittance18_5: it.ssf18_5,
  }));
}

/**
 * Delete a payroll run (only in DRAFT status).
 */
async function deletePayrollRun(runId) {
  const run = await prisma.payrollRun.findUnique({
    where: { id: Number(runId) },
    include: { voucher: true },
  });

  if (!run) throw new Error("Payroll run not found");
  if (run.status !== "DRAFT" && run.status !== "REJECTED") {
    throw new Error(`Cannot delete payroll run with status ${run.status}. Only DRAFT or REJECTED runs can be deleted.`);
  }
  if (run.voucherId) {
    throw new Error("Cannot delete payroll run because a payment voucher has already been generated.");
  }

  return prisma.$transaction(async (tx) => {
    // Delete linked payslips
    await tx.payslip.deleteMany({
      where: { payrollRunId: run.id },
    });
    // Delete payroll items
    await tx.payrollItem.deleteMany({
      where: { payrollRunId: run.id },
    });
    // Delete payroll run
    return tx.payrollRun.delete({
      where: { id: run.id },
    });
  });
}

module.exports = {
  getEmployeeCompensations,
  updateEmployeeCompensation,
  createPayrollRun,
  getPayrollRuns,
  getPayrollRunById,
  updatePayrollItem,
  submitPayrollRun,
  approvePayrollRun,
  rejectPayrollRun,
  markPayrollPaid,
  generateVoucherForPayroll,
  exportBankSchedule,
  exportTaxSchedule,
  exportSsnitSchedule,
  deletePayrollRun,
};
