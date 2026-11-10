const prisma = require("../config/prisma");
const notificationService = require("./notificationService");
const voucherService = require("./voucherService");

const REQUEST_INCLUDE = {
  requestedBy: { select: { id: true, firstName: true, lastName: true } },
  lineItems: { orderBy: { sortOrder: "asc" } },
  quotations: {
    include: { supplier: true },
    orderBy: { quotedPrice: "asc" },
  },
  selectedQuotation: { include: { supplier: true } },
  voucher: { select: { id: true, pvNumber: true, status: true, totalAmount: true } },
};

async function notifyPermissionHolders(permissionKey, title, message) {
  const grants = await prisma.rolePermission.findMany({
    where: { permission: { key: permissionKey } },
    select: { roleId: true },
  });
  const roleIds = [...new Set(grants.map(({ roleId }) => roleId))];
  if (!roleIds.length) return;
  const employees = await prisma.employee.findMany({
    where: { roleId: { in: roleIds }, active: true },
    select: { id: true },
  });
  await Promise.all(employees.map(({ id }) => notificationService.notify(id, title, message)));
}

async function nextRequestNumber() {
  const year = new Date().getFullYear();
  const existing = await prisma.procurementRequest.findMany({
    where: { requestNumber: { startsWith: `PR-${year}-` } },
    select: { requestNumber: true },
  });
  const latest = existing.reduce((max, request) => {
    const suffix = Number(request.requestNumber.slice(request.requestNumber.lastIndexOf("-") + 1));
    return Number.isFinite(suffix) ? Math.max(max, suffix) : max;
  }, 0);
  return `PR-${year}-${String(latest + 1).padStart(4, "0")}`;
}

async function createRequest({ requestedById, title, justification, requiredByDate, lineItems }) {
  if (!Array.isArray(lineItems) || lineItems.length === 0) {
    throw new Error("Add at least one procurement item.");
  }
  const cleanItems = lineItems.map((item, index) => {
    const quantity = Number(item.quantity);
    if (!item.description?.trim()) throw new Error(`Procurement item ${index + 1} needs a description.`);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error(`Procurement item ${index + 1} has an invalid quantity.`);
    return {
      category: item.category,
      description: item.description.trim(),
      quantity,
      sortOrder: index,
    };
  });
  const requiredDate = requiredByDate ? new Date(requiredByDate) : null;
  if (requiredDate && !Number.isFinite(requiredDate.getTime())) {
    throw new Error("The required-by date is invalid.");
  }

  let request;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const requestNumber = await nextRequestNumber();
    try {
      request = await prisma.procurementRequest.create({
        data: {
          requestNumber,
          title: title.trim(),
          justification: justification.trim(),
          requiredByDate: requiredDate,
          requestedById: Number(requestedById),
          lineItems: { create: cleanItems },
        },
        include: REQUEST_INCLUDE,
      });
      break;
    } catch (error) {
      if (error.code !== "P2002" || attempt === 4) throw error;
    }
  }

  await notifyPermissionHolders(
    "procurement.manage",
    "New office procurement request",
    `${request.requestNumber}: ${request.title} is waiting for supplier sourcing.`
  );
  return request;
}

async function listRequests({ employeeId, permissions = [] }) {
  const canManage = permissions.includes("procurement.manage");
  const canProcessVouchers = permissions.includes("vouchers.create");
  return prisma.procurementRequest.findMany({
    where: canManage
      ? {}
      : canProcessVouchers
        ? { status: { in: ["SUBMITTED_TO_ACCOUNTANT", "VOUCHER_RAISED", "DELIVERY_RECORDED", "COMPLETED"] } }
        : { requestedById: Number(employeeId) },
    include: REQUEST_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
}

async function upsertSupplier({ name, goodsServices, contactName, contactPhone }) {
  return prisma.procurementSupplier.upsert({
    where: { name: name.trim() },
    update: {
      goodsServices: goodsServices.trim(),
      contactName: contactName?.trim() || null,
      contactPhone: contactPhone?.trim() || null,
      active: true,
    },
    create: {
      name: name.trim(),
      goodsServices: goodsServices.trim(),
      contactName: contactName?.trim() || null,
      contactPhone: contactPhone?.trim() || null,
    },
  });
}

async function getSuppliers() {
  const [suppliers, completedRequests] = await Promise.all([
    prisma.procurementSupplier.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.procurementRequest.findMany({
      where: { status: "COMPLETED", selectedQuotationId: { not: null } },
      select: {
        deliveryOnTime: true,
        inspectionPassed: true,
        inspectionQualityRating: true,
        selectedQuotation: { select: { supplierId: true } },
      },
    }),
  ]);

  const histories = new Map();
  for (const request of completedRequests) {
    const quotation = request.selectedQuotation;
    if (!quotation) continue;
    const history = histories.get(quotation.supplierId) || {
      completedOrders: 0,
      onTimeDeliveries: 0,
      inspectedOrders: 0,
      passedInspections: 0,
      qualityTotal: 0,
      qualityCount: 0,
    };
    history.completedOrders += 1;
    if (request.inspectionQualityRating !== null) {
      history.qualityTotal += request.inspectionQualityRating;
      history.qualityCount += 1;
    }
    if (request.deliveryOnTime) history.onTimeDeliveries += 1;
    if (request.inspectionPassed !== null) {
      history.inspectedOrders += 1;
      if (request.inspectionPassed) history.passedInspections += 1;
    }
    histories.set(quotation.supplierId, history);
  }

  return suppliers.map((supplier) => {
    const history = histories.get(supplier.id);
    return {
      ...supplier,
      trackRecord: history ? {
        completedOrders: history.completedOrders,
        onTimeDeliveryPercent: Math.round((history.onTimeDeliveries / history.completedOrders) * 100),
        averageQualityRating: history.qualityCount
          ? Math.round((history.qualityTotal / history.qualityCount) * 10) / 10
          : null,
        inspectionPassPercent: history.inspectedOrders
          ? Math.round((history.passedInspections / history.inspectedOrders) * 100)
          : null,
      } : {
        completedOrders: 0,
        onTimeDeliveryPercent: null,
        averageQualityRating: null,
        inspectionPassPercent: null,
      },
    };
  });
}

async function upsertQuotation({
  procurementRequestId,
  submittedById,
  supplierId,
  quoteNumber,
  quotedPrice,
  qualityRating,
  qualityNotes,
  deliveryDays,
  deliveryNotes,
  installationIncluded,
  afterSalesService,
  invoiceNumber,
  invoiceDate,
  invoiceValidUntil,
  paymentTerm,
  mobilizationAmount,
  evaluationNotes,
}) {
  const request = await prisma.procurementRequest.findUnique({
    where: { id: Number(procurementRequestId) },
  });
  if (!request) throw new Error("Procurement request not found.");
  if (!["SUBMITTED", "SOURCING"].includes(request.status)) {
    throw new Error("Supplier quotations can only be updated while sourcing is in progress.");
  }
  const supplier = await prisma.procurementSupplier.findUnique({ where: { id: Number(supplierId) } });
  if (!supplier?.active) throw new Error("Choose an active supplier.");

  const issued = new Date(invoiceDate);
  const validUntil = new Date(invoiceValidUntil);
  if (!Number.isFinite(issued.getTime()) || !Number.isFinite(validUntil.getTime()) || validUntil < issued) {
    throw new Error("Invoice validity dates are invalid; validity must end on or after the invoice date.");
  }
  const mobilization = mobilizationAmount === undefined || mobilizationAmount === null
    ? null
    : Number(mobilizationAmount);
  if (paymentTerm === "MOBILIZATION" && (!Number.isFinite(mobilization) || mobilization <= 0 || mobilization > Number(quotedPrice))) {
    throw new Error("Enter a mobilization amount greater than zero and no more than the quoted price.");
  }
  if (paymentTerm === "FULL_AFTER_EXECUTION" && mobilization !== null) {
    throw new Error("Mobilization amount is only used for mobilization payment terms.");
  }

  const data = {
    quoteNumber: quoteNumber?.trim() || null,
    quotedPrice: Number(quotedPrice),
    qualityRating: Number(qualityRating),
    qualityNotes: qualityNotes.trim(),
    deliveryDays: Number(deliveryDays),
    deliveryNotes: deliveryNotes?.trim() || null,
    installationIncluded: Boolean(installationIncluded),
    afterSalesService: afterSalesService?.trim() || null,
    invoiceNumber: invoiceNumber.trim(),
    invoiceDate: issued,
    invoiceValidUntil: validUntil,
    paymentTerm,
    mobilizationAmount: mobilization,
    evaluationNotes: evaluationNotes?.trim() || null,
    submittedById: Number(submittedById),
  };
  const quotation = await prisma.supplierQuotation.upsert({
    where: {
      procurementRequestId_supplierId: {
        procurementRequestId: request.id,
        supplierId: supplier.id,
      },
    },
    update: data,
    create: { ...data, procurementRequestId: request.id, supplierId: supplier.id },
    include: { supplier: true },
  });
  if (request.status === "SUBMITTED") {
    await prisma.procurementRequest.update({
      where: { id: request.id },
      data: { status: "SOURCING" },
    });
  }
  return quotation;
}

async function awardAndSubmit({ procurementRequestId, quotationId }) {
  const request = await prisma.procurementRequest.findUnique({
    where: { id: Number(procurementRequestId) },
    include: { quotations: true },
  });
  if (!request) throw new Error("Procurement request not found.");
  if (!["SUBMITTED", "SOURCING"].includes(request.status)) {
    throw new Error("This procurement request has already been submitted or closed.");
  }
  const quotation = request.quotations.find((item) => item.id === Number(quotationId));
  if (!quotation) throw new Error("The selected quotation does not belong to this request.");
  const validUntil = new Date(
    `${quotation.invoiceValidUntil.toISOString().slice(0, 10)}T23:59:59.999Z`
  );
  if (validUntil < new Date()) {
    throw new Error("The selected supplier invoice/quotation has expired; request a valid quotation before award.");
  }
  const updatedCount = await prisma.procurementRequest.updateMany({
    where: {
      id: request.id,
      status: { in: ["SUBMITTED", "SOURCING"] },
      selectedQuotationId: null,
    },
    data: {
      selectedQuotationId: quotation.id,
      status: "SUBMITTED_TO_ACCOUNTANT",
      accountantSubmittedAt: new Date(),
    },
  });
  if (updatedCount.count !== 1) {
    throw new Error("Another Procurement officer has already submitted an award for this request.");
  }
  const updated = await prisma.procurementRequest.findUnique({
    where: { id: request.id },
    include: REQUEST_INCLUDE,
  });
  await notifyPermissionHolders(
    "vouchers.create",
    "Procurement award ready for voucher",
    `${updated.requestNumber} was awarded to ${updated.selectedQuotation.supplier.name} and is ready for a payment voucher.`
  );
  return updated;
}

async function createVoucherFromRequest({ procurementRequestId, actingEmployeeId, type }) {
  const request = await prisma.procurementRequest.findUnique({
    where: { id: Number(procurementRequestId) },
    include: { selectedQuotation: { include: { supplier: true } }, voucher: true, lineItems: true },
  });
  if (!request) throw new Error("Procurement request not found.");
  if (request.voucher) throw new Error(`A voucher (${request.voucher.pvNumber}) already exists for this procurement request.`);
  if (request.status !== "SUBMITTED_TO_ACCOUNTANT" || !request.selectedQuotation) {
    throw new Error("Only an awarded procurement request submitted to the Accountant can be converted to a voucher.");
  }
  const quote = request.selectedQuotation;
  const voucher = await voucherService.createVoucher({
    type,
    entryType: "DEBIT",
    date: new Date().toISOString(),
    payee: quote.supplier.name,
    details: `${request.requestNumber} — ${request.title}. Payment term: ${quote.paymentTerm === "MOBILIZATION" ? `Mobilization GHS ${quote.mobilizationAmount.toFixed(2)}` : "Full payment after execution"}. Invoice ${quote.invoiceNumber} valid until ${quote.invoiceValidUntil.toISOString().slice(0, 10)}.`,
    preparedById: actingEmployeeId,
    procurementRequestId: request.id,
    lineItems: [{
      description: `${request.requestNumber}: ${request.title}`,
      amount: quote.quotedPrice,
    }],
  });
  await prisma.procurementRequest.update({
    where: { id: request.id },
    data: { status: "VOUCHER_RAISED", voucherRaisedAt: new Date() },
  });
  return voucher;
}

async function recordDelivery({ procurementRequestId, ...delivery }) {
  const request = await prisma.procurementRequest.findUnique({
    where: { id: Number(procurementRequestId) },
    include: { selectedQuotation: true },
  });
  if (!request) throw new Error("Procurement request not found.");
  if (!["VOUCHER_RAISED", "DELIVERY_RECORDED"].includes(request.status)) {
    throw new Error("Record delivery after the Accountant has raised the voucher.");
  }
  const deliveredAt = new Date(delivery.deliveredAt);
  if (!Number.isFinite(deliveredAt.getTime())) throw new Error("The delivery date is invalid.");
  if (deliveredAt > new Date()) throw new Error("The delivery date cannot be in the future.");
  if (!delivery.deliveryNotes.trim() || !delivery.inspectionNotes.trim()) {
    throw new Error("Delivery notes and after-delivery inspection notes are required.");
  }
  if (
    request.selectedQuotation.installationIncluded &&
    typeof delivery.installationCompleted !== "boolean"
  ) {
    throw new Error("Record whether the required installation has been completed.");
  }

  const expectedBy = new Date(request.accountantSubmittedAt || request.createdAt);
  expectedBy.setDate(expectedBy.getDate() + request.selectedQuotation.deliveryDays);
  return prisma.procurementRequest.update({
    where: { id: request.id },
    data: {
      deliveredAt,
      deliveryOnTime: deliveredAt <= expectedBy,
      deliveryNotes: delivery.deliveryNotes.trim(),
      inspectedAt: new Date(),
      inspectionPassed: delivery.inspectionPassed,
      inspectionQualityRating: Number(delivery.inspectionQualityRating),
      inspectionNotes: delivery.inspectionNotes.trim(),
      installationCompleted: delivery.installationCompleted ?? null,
      afterSalesNotes: delivery.afterSalesNotes?.trim() || null,
      status: "DELIVERY_RECORDED",
    },
    include: REQUEST_INCLUDE,
  });
}

async function completeRequest({ procurementRequestId }) {
  const request = await prisma.procurementRequest.findUnique({
    where: { id: Number(procurementRequestId) },
    include: { selectedQuotation: true },
  });
  if (!request) throw new Error("Procurement request not found.");
  if (request.status !== "DELIVERY_RECORDED" || request.inspectionPassed !== true) {
    throw new Error("A request can only be closed after a passed after-delivery inspection.");
  }
  if (request.selectedQuotation.installationIncluded && request.installationCompleted !== true) {
    throw new Error("Complete and record the supplier installation before closing this request.");
  }
  return prisma.procurementRequest.update({
    where: { id: request.id },
    data: { status: "COMPLETED", completedAt: new Date() },
    include: REQUEST_INCLUDE,
  });
}

module.exports = {
  createRequest,
  listRequests,
  upsertSupplier,
  getSuppliers,
  upsertQuotation,
  awardAndSubmit,
  createVoucherFromRequest,
  recordDelivery,
  completeRequest,
};
