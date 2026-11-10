const prisma = require("../config/prisma");
const { amountToWords } = require("../utils/amountToWords");
const notificationService = require("./notificationService");

const REQUEST_INCLUDE = {
  requestedBy: { select: { id: true, firstName: true, lastName: true } },
  voucher: { select: { id: true, pvNumber: true, status: true } },
  lineItems: { orderBy: { sortOrder: "asc" } },
  attachments: { orderBy: { uploadedAt: "asc" } },
};

// "PV-2026-0001" reuses the exact same numbering scheme as a normal
// voucher — this IS a normal voucher once created, just pre-filled.
async function generatePvNumber() {
  const year = new Date().getFullYear();
  const count = await prisma.voucher.count({ where: { pvNumber: { startsWith: `PV-${year}-` } } });
  return `PV-${year}-${String(count + 1).padStart(4, "0")}`;
}

// Every employee currently holding a role with the given permission —
// used to tell the Accountant(s) a new request has come in, without
// hardcoding who "the Accountant" is.
async function notifyHoldersOfPermission(permissionKey, title, message) {
  const rolePermissions = await prisma.rolePermission.findMany({
    where: { permission: { key: permissionKey } },
    select: { roleId: true },
  });
  const roleIds = [...new Set(rolePermissions.map((rp) => rp.roleId))];
  if (roleIds.length === 0) return;

  const employees = await prisma.employee.findMany({ where: { roleId: { in: roleIds } }, select: { id: true } });
  await Promise.all(employees.map((e) => notificationService.notify(e.id, title, message)));
}

async function createRequest({ requestedById, purpose, lineItems }) {
  if (!Array.isArray(lineItems) || lineItems.length === 0) {
    throw new Error("At least one line item is required — what's this money for, and how much for each part?");
  }
  const cleanLineItems = lineItems.map((item, index) => {
    const amount = Number(item.amount);
    if (!item.description || !item.description.trim()) throw new Error(`Line ${index + 1} is missing a description`);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error(`Line ${index + 1} has an invalid amount`);
    return { description: item.description.trim(), amount, sortOrder: index };
  });
  const amount = cleanLineItems.reduce((sum, item) => sum + item.amount, 0);

  const request = await prisma.moneyRequest.create({
    data: {
      requestedById: Number(requestedById),
      purpose,
      amount,
      lineItems: { create: cleanLineItems },
    },
    include: REQUEST_INCLUDE,
  });

  await notifyHoldersOfPermission(
    "vouchers.create",
    "New money request",
    `${request.requestedBy.firstName} ${request.requestedBy.lastName} requested GH₵${amount.toFixed(2)} for "${purpose}".`
  );

  return request;
}

// Appends a supporting document (receipt, quotation, memo) to a request
// — can be called more than once to attach several. Only while the
// request is still pending, and only by the person who made it.
async function addAttachment({ requestId, actingEmployeeId, fileUrl, fileName, fileType }) {
  const request = await prisma.moneyRequest.findUnique({ where: { id: Number(requestId) } });
  if (!request) throw new Error("Request not found");
  if (request.requestedById !== Number(actingEmployeeId)) throw new Error("This isn't your request");
  if (request.status !== "PENDING") throw new Error("This request has already been actioned — attachments can only be added while it's pending");

  await prisma.moneyRequestAttachment.create({
    data: { moneyRequestId: request.id, fileUrl, fileName, fileType },
  });

  return prisma.moneyRequest.findUnique({ where: { id: request.id }, include: REQUEST_INCLUDE });
}

async function listMine(employeeId) {
  return prisma.moneyRequest.findMany({
    where: { requestedById: Number(employeeId) },
    include: REQUEST_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
}

async function listPending() {
  return prisma.moneyRequest.findMany({
    where: { status: "PENDING" },
    include: REQUEST_INCLUDE,
    orderBy: { createdAt: "asc" },
  });
}

async function declineRequest({ requestId, reason, actingEmployeeId }) {
  const request = await prisma.moneyRequest.findUnique({ where: { id: Number(requestId) } });
  if (!request) throw new Error("Request not found");
  if (request.status !== "PENDING") throw new Error("This request has already been actioned");

  const updated = await prisma.moneyRequest.update({
    where: { id: request.id },
    data: { status: "DECLINED", declineReason: reason || "Declined" },
    include: REQUEST_INCLUDE,
  });

  await notificationService.notify(
    updated.requestedById,
    "Money request declined",
    `Your request for GH₵${updated.amount.toFixed(2)} was declined: ${updated.declineReason}`
  );

  return updated;
}

// Turns a pending request into a real DRAFT voucher — payee is the
// requester, one line item pre-filled from the request's purpose/amount.
// Built directly here (not via voucherService) to keep this a one-way
// dependency; the Accountant continues from the normal voucher detail
// page afterward (add more line items if needed, sign, submit) exactly
// like any other voucher.
async function convertToVoucher({ requestId, type, entryType, date, actingEmployeeId }) {
  const request = await prisma.moneyRequest.findUnique({ where: { id: Number(requestId) }, include: REQUEST_INCLUDE });
  if (!request) throw new Error("Request not found");
  if (request.status !== "PENDING") throw new Error("This request has already been actioned");

  const pvNumber = await generatePvNumber();
  const requesterName = `${request.requestedBy.firstName} ${request.requestedBy.lastName}`;

  const voucher = await prisma.$transaction(async (tx) => {
    const created = await tx.voucher.create({
      data: {
        pvNumber,
        type,
        entryType: entryType === "CREDIT" ? "CREDIT" : "DEBIT",
        date: new Date(date),
        payee: requesterName,
        details: request.purpose,
        totalAmount: request.amount,
        amountInWords: amountToWords(request.amount),
        preparedById: Number(actingEmployeeId),
        lineItems: {
          create: request.lineItems.map((item) => ({
            description: item.description,
            amount: item.amount,
            sortOrder: item.sortOrder,
          })),
        },
      },
      include: { lineItems: true },
    });

    await tx.moneyRequest.update({
      where: { id: request.id },
      data: { status: "ACTIONED", voucherId: created.id },
    });

    return created;
  });

  await notificationService.notify(
    request.requestedById,
    "Your money request is being processed",
    `${pvNumber} has been started for your request ("${request.purpose}") and is now going through sign-off.`
  );

  return voucher;
}

module.exports = { createRequest, listMine, listPending, declineRequest, convertToVoucher, addAttachment };