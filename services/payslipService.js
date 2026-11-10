const prisma = require("../config/prisma");
const notificationService = require("./notificationService");

/**
 * Calculations helper matching UGBS Ghana payroll format:
 * - CONSO SAL = BASE SALARY + OTHER ALLOW (TRANSPORT & HOUSING)
 * - SSF 5.5%  = Employee SSF contribution (5.5% of BASE or CONSO; standard is 5.5% of Base/Conso)
 * - TAXABLE SAL = CONSO SAL - SSF 5.5% (or Conso Sal depending on policy)
 * - GROSS SAL = CONSO SAL
 * - NET SAL = GROSS SAL - SSF 5.5% - TAX DED
 * - SSF 13.0% = Employer SSF contribution (13% of Basic)
 * - SSF 18.5% = Total SSF (5.5% + 13.0%)
 */
function computeSalaryFields(data) {
  const baseSalary = Number(data.baseSalary) || 0;
  const otherAllow = Number(data.otherAllow) || 0;
  
  const consoSal = data.consoSal !== undefined && data.consoSal !== null
    ? Number(data.consoSal)
    : Math.round((baseSalary + otherAllow) * 100) / 100;

  // By default in Ghana Tier 1+2: SSF 5.5% is calculated on Basic Salary
  const ssf5_5 = data.ssf5_5 !== undefined && data.ssf5_5 !== null
    ? Number(data.ssf5_5)
    : Math.round(baseSalary * 0.055 * 100) / 100;

  const taxableSal = data.taxableSal !== undefined && data.taxableSal !== null
    ? Number(data.taxableSal)
    : Math.max(0, Math.round((consoSal - ssf5_5) * 100) / 100);

  const taxDed = data.taxDed !== undefined && data.taxDed !== null
    ? Number(data.taxDed)
    : 0;

  const grossSal = data.grossSal !== undefined && data.grossSal !== null
    ? Number(data.grossSal)
    : consoSal;

  const netSal = data.netSal !== undefined && data.netSal !== null
    ? Number(data.netSal)
    : Math.round((grossSal - ssf5_5 - taxDed) * 100) / 100;

  const ssf13_0 = data.ssf13_0 !== undefined && data.ssf13_0 !== null
    ? Number(data.ssf13_0)
    : Math.round(baseSalary * 0.13 * 100) / 100;

  const ssf18_5 = data.ssf18_5 !== undefined && data.ssf18_5 !== null
    ? Number(data.ssf18_5)
    : Math.round((ssf5_5 + ssf13_0) * 100) / 100;

  return {
    baseSalary,
    otherAllow,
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

async function createPayslip({ createdById, data }) {
  const employee = await prisma.employee.findUnique({
    where: { id: Number(data.employeeId) },
    include: { department: true },
  });

  if (!employee) {
    throw new Error("Employee not found");
  }

  const computed = computeSalaryFields(data);

  const employeeName = data.employeeName || `${employee.firstName} ${employee.lastName}`.trim();
  const employeeNumber = data.employeeNumber || employee.staffId;
  const designation = data.designation || employee.position || "Staff";
  const department = data.department || employee.department?.name || "General";
  const location = data.location || "Accra, Head Office";
  const paymentDate = new Date(data.paymentDate);

  const status = data.status || "DRAFT";
  const issuedAt = status === "ISSUED" ? new Date() : null;

  const payslip = await prisma.payslip.create({
    data: {
      employeeId: employee.id,
      createdById: Number(createdById),
      employeeName,
      employeeNumber,
      designation,
      department,
      location,
      month: data.month,
      paymentDate,
      ...computed,
      status,
      issuedAt,
      notes: data.notes || null,
    },
    include: {
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          staffId: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  });

  // Notify employee if issued immediately
  if (status === "ISSUED") {
    await notificationService.notify(
      employee.id,
      "Payslip Issued",
      `Your payslip for ${data.month} has been prepared and issued. You can view or download it in your portal.`
    );
  }

  return payslip;
}

async function updatePayslip(id, data) {
  const existing = await prisma.payslip.findUnique({
    where: { id: Number(id) },
  });

  if (!existing) {
    throw new Error("Payslip not found");
  }

  const updateData = {};
  if (data.employeeName) updateData.employeeName = data.employeeName;
  if (data.employeeNumber) updateData.employeeNumber = data.employeeNumber;
  if (data.designation) updateData.designation = data.designation;
  if (data.department) updateData.department = data.department;
  if (data.location) updateData.location = data.location;
  if (data.month) updateData.month = data.month;
  if (data.paymentDate) updateData.paymentDate = new Date(data.paymentDate);
  if (data.notes !== undefined) updateData.notes = data.notes;

  // Re-compute financial fields if any salary field was provided
  const hasFinancialUpdate = [
    "baseSalary",
    "otherAllow",
    "consoSal",
    "ssf5_5",
    "taxableSal",
    "taxDed",
    "grossSal",
    "netSal",
    "ssf13_0",
    "ssf18_5",
  ].some((k) => data[k] !== undefined);

  if (hasFinancialUpdate) {
    const merged = {
      baseSalary: data.baseSalary !== undefined ? data.baseSalary : existing.baseSalary,
      otherAllow: data.otherAllow !== undefined ? data.otherAllow : existing.otherAllow,
      consoSal: data.consoSal !== undefined ? data.consoSal : existing.consoSal,
      ssf5_5: data.ssf5_5 !== undefined ? data.ssf5_5 : existing.ssf5_5,
      taxableSal: data.taxableSal !== undefined ? data.taxableSal : existing.taxableSal,
      taxDed: data.taxDed !== undefined ? data.taxDed : existing.taxDed,
      grossSal: data.grossSal !== undefined ? data.grossSal : existing.grossSal,
      netSal: data.netSal !== undefined ? data.netSal : existing.netSal,
      ssf13_0: data.ssf13_0 !== undefined ? data.ssf13_0 : existing.ssf13_0,
      ssf18_5: data.ssf18_5 !== undefined ? data.ssf18_5 : existing.ssf18_5,
    };
    Object.assign(updateData, computeSalaryFields(merged));
  }

  if (data.status) {
    updateData.status = data.status;
    if (data.status === "ISSUED" && existing.status !== "ISSUED") {
      updateData.issuedAt = new Date();
    }
  }

  const updated = await prisma.payslip.update({
    where: { id: Number(id) },
    data: updateData,
    include: {
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          staffId: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  });

  if (data.status === "ISSUED" && existing.status !== "ISSUED") {
    await notificationService.notify(
      existing.employeeId,
      "Payslip Issued",
      `Your payslip for ${updated.month} has been issued. You can view or download it in your portal.`
    );
  }

  return updated;
}

async function issuePayslip(id) {
  return updatePayslip(id, { status: "ISSUED" });
}

async function deletePayslip(id) {
  const existing = await prisma.payslip.findUnique({
    where: { id: Number(id) },
  });

  if (!existing) {
    throw new Error("Payslip not found");
  }

  await prisma.payslip.delete({
    where: { id: Number(id) },
  });

  return { success: true, message: "Payslip deleted successfully" };
}

async function getPayslipById(id) {
  const payslip = await prisma.payslip.findUnique({
    where: { id: Number(id) },
    include: {
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          staffId: true,
          position: true,
          department: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          staffId: true,
        },
      },
    },
  });

  if (!payslip) {
    throw new Error("Payslip not found");
  }

  return payslip;
}

async function listPayslips({ employeeId, month, status, department, search }) {
  const where = {};

  if (employeeId) {
    where.employeeId = Number(employeeId);
  }

  if (month) {
    where.month = { contains: month };
  }

  if (status) {
    where.status = status;
  }

  if (department) {
    where.department = { contains: department };
  }

  if (search) {
    where.OR = [
      { employeeName: { contains: search } },
      { employeeNumber: { contains: search } },
      { designation: { contains: search } },
      { department: { contains: search } },
    ];
  }

  return prisma.payslip.findMany({
    where,
    include: {
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          staffId: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
        },
      },
    },
    orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
  });
}

module.exports = {
  createPayslip,
  updatePayslip,
  issuePayslip,
  deletePayslip,
  getPayslipById,
  listPayslips,
  computeSalaryFields,
};
