const prisma = require("../config/prisma");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");
const { amountToWords } = require("../utils/amountToWords");
const { encrypt, decrypt, maskAccountNumber, maskChequeNumber } = require("../utils/encryption");
const notificationService = require("./notificationService");

const VOUCHER_INCLUDE = {
  lineItems: { orderBy: { sortOrder: "asc" } },
  preparedBy: { select: { id: true, firstName: true, lastName: true } },
  authoriser: { select: { id: true, firstName: true, lastName: true } },
  approver: { select: { id: true, firstName: true, lastName: true } },
  moneyRequest: { select: { requestedById: true } },
  procurementRequest: { select: { id: true, requestNumber: true, status: true } },
};

function formatVoucherSensitiveFields(voucher, decryptSensitive = false) {
  if (!voucher) return voucher;
  return {
    ...voucher,
    chequeNumber: decryptSensitive
      ? decrypt(voucher.chequeNumber)
      : maskChequeNumber(voucher.chequeNumber),
    transferAccountNumber: decryptSensitive
      ? decrypt(voucher.transferAccountNumber)
      : maskAccountNumber(voucher.transferAccountNumber),
    transferBankOrMerchant: decrypt(voucher.transferBankOrMerchant),
    transferReference: decryptSensitive
      ? decrypt(voucher.transferReference)
      : (voucher.transferReference ? "••••••••" : null),
    isEncryptedAtRest: true,
    is2FaDecrypted: decryptSensitive,
  };
}

// "PV-2026-0001" — sequential within the current calendar year, so
// numbering resets each year the way a physical voucher book would.
// Small race risk on truly simultaneous creation is an accepted tradeoff
// here, same as elsewhere in this codebase — a genuine sequence table
// would be the fully race-proof version if that ever matters.
async function generatePvNumber() {
  const year = new Date().getFullYear();
  const existing = await prisma.voucher.findMany({
    where: { pvNumber: { startsWith: `PV-${year}-` } },
    select: { pvNumber: true },
  });
  // Highest existing suffix, not a count — a count undercounts (and so
  // collides with a still-existing number) if any voucher for the year
  // was ever deleted.
  const highest = existing.reduce((max, v) => {
    const suffix = parseInt(v.pvNumber.slice(v.pvNumber.lastIndexOf("-") + 1), 10);
    return Number.isFinite(suffix) && suffix > max ? suffix : max;
  }, 0);
  return `PV-${year}-${String(highest + 1).padStart(4, "0")}`;
}

function recalcTotal(lineItems) {
  return lineItems.reduce((sum, li) => sum + Number(li.amount), 0);
}

async function assertIsDraftOwner(voucher, actingEmployeeId) {
  if (voucher.status !== "DRAFT") {
    throw new Error("This voucher is no longer a draft and can't be edited");
  }
  if (voucher.preparedById !== Number(actingEmployeeId)) {
    throw new Error("Only the Accountant who created this voucher can edit it");
  }
}

// generatePvNumber() counts existing vouchers to guess the next number,
// which isn't safe against two near-simultaneous creates computing the
// same number (a double-click, or two people submitting close
// together), or against a gap in the sequence. Rather than make that
// count-based guess airtight, this retries on exactly that failure —
// simpler, and correct even if the underlying cause changes later.
async function createVoucher({
  type,
  entryType,
  date,
  payee,
  details,
  preparedById,
  procurementRequestId,
  lineItems,
}) {
  const cleanLineItems = (lineItems || []).map((item, index) => ({
    description: item.description,
    amount: Number(item.amount),
    sortOrder: index,
  }));
  const totalAmount = recalcTotal(cleanLineItems);
  const MAX_ATTEMPTS = 5;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const pvNumber = await generatePvNumber();
    try {
      return await prisma.voucher.create({
        data: {
          pvNumber,
          type,
          entryType: entryType === "CREDIT" ? "CREDIT" : "DEBIT",
          date: new Date(date),
          payee,
          details,
          preparedById: Number(preparedById),
          procurementRequestId: procurementRequestId ? Number(procurementRequestId) : undefined,
          totalAmount,
          lineItems: cleanLineItems.length ? { create: cleanLineItems } : undefined,
        },
        include: VOUCHER_INCLUDE,
      });
    } catch (err) {
      const isPvNumberCollision = err.code === "P2002" && err.meta?.target?.includes("pvNumber");
      if (!isPvNumberCollision || attempt === MAX_ATTEMPTS) throw err;
      // Someone else took this number between our count and our insert — recompute and try again.
    }
  }
}

// Draft-owner only, same as editing — once it's been sent for
// authorisation, other people are involved and it shouldn't just
// vanish. If this voucher came from a converted money request, that
// request goes back to PENDING rather than being left silently
// pointing at a voucher that no longer exists.
async function deleteVoucher(voucherId, actingEmployeeId) {
  const voucher = await prisma.voucher.findUnique({
    where: { id: Number(voucherId) },
    include: { moneyRequest: true, procurementRequest: true },
  });
  if (!voucher) throw new Error("Voucher not found");
  await assertIsDraftOwner(voucher, actingEmployeeId);

  await prisma.$transaction(async (tx) => {
    if (voucher.moneyRequest) {
      await tx.moneyRequest.update({
        where: { id: voucher.moneyRequest.id },
        data: { status: "PENDING", voucherId: null },
      });
    }
    if (voucher.procurementRequest) {
      await tx.procurementRequest.update({
        where: { id: voucher.procurementRequest.id },
        data: { status: "SUBMITTED_TO_ACCOUNTANT", voucherRaisedAt: null },
      });
    }
    await tx.voucherLineItem.deleteMany({ where: { voucherId: voucher.id } });
    await tx.voucher.delete({ where: { id: voucher.id } });
  });

  return { deleted: true };
}

async function updateVoucher({ voucherId, actingEmployeeId, entryType, date, payee, details }) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(voucherId) } });
  if (!voucher) throw new Error("Voucher not found");

  // Changing classification between Debit and Credit is strictly prohibited after voucher is raised
  if (entryType && entryType !== voucher.entryType) {
    throw new Error("Changing classification between DEBIT and CREDIT is not permitted once the voucher has been raised.");
  }

  // Core voucher editing (date, payee, details) is restricted to the draft owner.
  const isUpdatingCoreFields = date !== undefined || payee !== undefined || details !== undefined;
  if (isUpdatingCoreFields) {
    await assertIsDraftOwner(voucher, actingEmployeeId);
  }

  const updated = await prisma.voucher.update({
    where: { id: voucher.id },
    data: {
      date: date ? new Date(date) : undefined,
      payee,
      details,
    },
    include: VOUCHER_INCLUDE,
  });
  return formatVoucherSensitiveFields(updated, false);
}

async function updateClassification({ voucherId, entryType }) {
  throw new Error("Changing classification between DEBIT and CREDIT is strictly prohibited after a voucher has been raised.");
}

async function batchUpdateClassification({ voucherIds, entryType }) {
  throw new Error("Changing classification between DEBIT and CREDIT is strictly prohibited after vouchers have been raised.");
}

async function getVoucherById(id, decryptSensitive = false) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(id) }, include: VOUCHER_INCLUDE });
  if (!voucher) throw new Error("Voucher not found");
  return formatVoucherSensitiveFields(voucher, decryptSensitive);
}

// Anyone with vouchers.view.all sees everything (audit); otherwise, only
// vouchers you prepared, or are/were the authoriser or approver on.
async function listVouchers({ actingEmployeeId, hasFullAccess, status, type, entryType, decryptSensitive = false }) {
  const where = {
    status: status || undefined,
    type: type || undefined,
    entryType: entryType || undefined,
    ...(hasFullAccess
      ? {}
      : {
          OR: [
            { preparedById: Number(actingEmployeeId) },
            { authoriserId: Number(actingEmployeeId) },
            { approverId: Number(actingEmployeeId) },
          ],
        }),
  };
  const vouchers = await prisma.voucher.findMany({
    where,
    include: VOUCHER_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
  return vouchers.map((v) => formatVoucherSensitiveFields(v, decryptSensitive));
}

// --- Line items (DRAFT only) ---

async function addLineItem({ voucherId, actingEmployeeId, description, amount }) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(voucherId) }, include: { lineItems: true } });
  if (!voucher) throw new Error("Voucher not found");
  await assertIsDraftOwner(voucher, actingEmployeeId);

  const sortOrder = voucher.lineItems.length;
  await prisma.voucherLineItem.create({
    data: { voucherId: voucher.id, description, amount: Number(amount), sortOrder },
  });

  const allItems = await prisma.voucherLineItem.findMany({ where: { voucherId: voucher.id } });
  return prisma.voucher.update({
    where: { id: voucher.id },
    data: { totalAmount: recalcTotal(allItems) },
    include: VOUCHER_INCLUDE,
  });
}

async function removeLineItem({ voucherId, lineItemId, actingEmployeeId }) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(voucherId) } });
  if (!voucher) throw new Error("Voucher not found");
  await assertIsDraftOwner(voucher, actingEmployeeId);

  await prisma.voucherLineItem.delete({ where: { id: Number(lineItemId) } });

  const allItems = await prisma.voucherLineItem.findMany({ where: { voucherId: voucher.id } });
  return prisma.voucher.update({
    where: { id: voucher.id },
    data: { totalAmount: recalcTotal(allItems) },
    include: VOUCHER_INCLUDE,
  });
}

// --- Submit for authorisation (Accountant signs + picks BOTH the
// Authoriser and the final Approver / Chief Exec. Officer up front) ---

async function submitForApproval({
  voucherId,
  actingEmployeeId,
  authoriserId,
  approverId,
  signatureText,
  signatureImageBase64,
  amountInWords,
}) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(voucherId) }, include: { lineItems: true } });
  if (!voucher) throw new Error("Voucher not found");
  await assertIsDraftOwner(voucher, actingEmployeeId);

  if (voucher.lineItems.length === 0) {
    throw new Error("Add at least one line item before submitting");
  }
  if (!signatureText && !signatureImageBase64) {
    throw new Error("Sign the voucher (typed or drawn) before submitting");
  }
  if (!authoriserId) {
    throw new Error("Choose who authorises this payment");
  }
  if (!approverId) {
    throw new Error("Choose who gives final approval (Chief Exec. Officer or delegate)");
  }

  let preparedSignatureUrl;
  if (signatureImageBase64) {
    preparedSignatureUrl = await uploadSignatureImage(signatureImageBase64, `voucher-${voucher.id}-prepared`);
  }

  const total = recalcTotal(voucher.lineItems);

  const updated = await prisma.voucher.update({
    where: { id: voucher.id },
    data: {
      status: "PENDING_AUTHORISATION",
      authoriserId: Number(authoriserId),
      approverId: Number(approverId),
      totalAmount: total,
      amountInWords: amountInWords || amountToWords(total),
      preparedSignatureText: signatureText || undefined,
      preparedSignatureUrl,
      preparedAt: new Date(),
      declineReason: null,
    },
    include: VOUCHER_INCLUDE,
  });

  await notificationService.notify(
    Number(authoriserId),
    "Voucher awaiting your authorisation",
    `${updated.pvNumber} (${updated.payee}) needs your signature to authorise payment.`
  );

  return updated;
}

// --- Stage 1: Authorise (moves to the final Approver) ---

async function authoriseVoucher({ voucherId, actingEmployeeId, signatureText, signatureImageBase64 }) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(voucherId) } });
  if (!voucher) throw new Error("Voucher not found");
  if (voucher.status !== "PENDING_AUTHORISATION") throw new Error("This voucher isn't awaiting authorisation");
  if (voucher.authoriserId !== Number(actingEmployeeId)) {
    throw new Error("This voucher wasn't sent to you for authorisation");
  }
  if (!signatureText && !signatureImageBase64) {
    throw new Error("Sign the voucher (typed or drawn) to authorise it");
  }

  let authoriserSignatureUrl;
  if (signatureImageBase64) {
    authoriserSignatureUrl = await uploadSignatureImage(signatureImageBase64, `voucher-${voucher.id}-authoriser`);
  }

  const updated = await prisma.voucher.update({
    where: { id: voucher.id },
    data: {
      status: "PENDING_APPROVAL",
      authoriserSignatureText: signatureText || undefined,
      authoriserSignatureUrl,
      authorisedAt: new Date(),
    },
    include: VOUCHER_INCLUDE,
  });

  await notificationService.notify(
    updated.approverId,
    "Voucher awaiting your approval",
    `${updated.pvNumber} (${updated.payee}) has been authorised and now needs your final signature.`
  );

  return updated;
}

// --- Stage 2: Final approval (Chief Exec. Officer or delegate) — locks permanently ---

async function approveVoucher({
  voucherId,
  actingEmployeeId,
  signatureText,
  signatureImageBase64,
  chequeNumber,
  chequeImageBase64,
  chequeImageMimetype,
  transferBankOrMerchant,
  transferAccountNumber,
  transferReference,
  transferReceiptBase64,
  transferReceiptMimetype,
}) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(voucherId) } });
  if (!voucher) throw new Error("Voucher not found");
  if (voucher.status !== "PENDING_APPROVAL") throw new Error("This voucher isn't awaiting final approval");
  if (voucher.approverId !== Number(actingEmployeeId)) {
    throw new Error("This voucher wasn't sent to you for approval");
  }
  if (!signatureText && !signatureImageBase64) {
    throw new Error("Sign the voucher (typed or drawn) to approve it");
  }
  if (voucher.type === "CHEQUE" && !chequeNumber) {
    throw new Error("Enter the cheque number you actually wrote before signing");
  }
  if (voucher.type === "TRANSFER" && (!transferBankOrMerchant || !transferAccountNumber || !transferReference)) {
    throw new Error("Enter the bank/merchant, account or phone number, and reference for the transfer you actually made before signing");
  }

  let approverSignatureUrl;
  if (signatureImageBase64) {
    approverSignatureUrl = await uploadSignatureImage(signatureImageBase64, `voucher-${voucher.id}-approver`);
  }

  let chequeImageUrl, chequeImageType;
  if (chequeImageBase64) {
    chequeImageUrl = await uploadSignatureImage(chequeImageBase64, `voucher-${voucher.id}-cheque`, chequeImageMimetype);
    chequeImageType = chequeImageMimetype;
  }

  let transferReceiptUrl, transferReceiptType;
  if (transferReceiptBase64) {
    transferReceiptUrl = await uploadSignatureImage(transferReceiptBase64, `voucher-${voucher.id}-transfer-receipt`, transferReceiptMimetype);
    transferReceiptType = transferReceiptMimetype;
  }

  const updated = await prisma.voucher.update({
    where: { id: voucher.id },
    data: {
      status: "APPROVED",
      approverSignatureText: signatureText || undefined,
      approverSignatureUrl,
      approvedAt: new Date(),
      chequeNumber: voucher.type === "CHEQUE" && chequeNumber ? encrypt(chequeNumber) : undefined,
      chequeImageUrl: chequeImageUrl || undefined,
      chequeImageType: chequeImageType || undefined,
      transferBankOrMerchant:
        voucher.type === "TRANSFER" && transferBankOrMerchant ? encrypt(transferBankOrMerchant) : undefined,
      transferAccountNumber:
        voucher.type === "TRANSFER" && transferAccountNumber ? encrypt(transferAccountNumber) : undefined,
      transferReference:
        voucher.type === "TRANSFER" && transferReference ? encrypt(transferReference) : undefined,
      transferReceiptUrl: transferReceiptUrl || undefined,
      transferReceiptType: transferReceiptType || undefined,
    },
    include: VOUCHER_INCLUDE,
  });

  await notificationService.notify(
    updated.preparedById,
    "Voucher signed and locked",
    `${updated.pvNumber} (${updated.payee}) has been fully signed and is ready to print.`
  );

  const moneyRequest = await prisma.moneyRequest.findUnique({ where: { voucherId: updated.id } });
  if (moneyRequest && moneyRequest.requestedById !== updated.preparedById) {
    await notificationService.notify(
      moneyRequest.requestedById,
      "Your money request has been approved",
      `${updated.pvNumber} for your request ("${moneyRequest.purpose}") has been fully signed and approved.`
    );
  }

  return formatVoucherSensitiveFields(updated, true);
}

// --- Decline — either the Authoriser (stage 1) or the final Approver
// (stage 2) can bounce it back to DRAFT with a reason ---

async function declineVoucher({ voucherId, actingEmployeeId, reason }) {
  const voucher = await prisma.voucher.findUnique({ where: { id: Number(voucherId) } });
  if (!voucher) throw new Error("Voucher not found");

  const isAuthoriserStage = voucher.status === "PENDING_AUTHORISATION" && voucher.authoriserId === Number(actingEmployeeId);
  const isApproverStage = voucher.status === "PENDING_APPROVAL" && voucher.approverId === Number(actingEmployeeId);

  if (!isAuthoriserStage && !isApproverStage) {
    throw new Error("This voucher isn't currently awaiting your signature");
  }

  const updated = await prisma.voucher.update({
    where: { id: voucher.id },
    data: {
      status: "DRAFT",
      declineReason: reason || "Sent back for correction",
      authoriserId: null,
      approverId: null,
      authoriserSignatureText: null,
      authoriserSignatureUrl: null,
      authorisedAt: null,
    },
    include: VOUCHER_INCLUDE,
  });

  await notificationService.notify(
    updated.preparedById,
    "Voucher sent back",
    `${updated.pvNumber} (${updated.payee}) was declined: ${updated.declineReason}`
  );

  return updated;
}

// Shared helper for both drawn-signature images and cheque photos/PDFs —
// both arrive as a base64 data URL from the frontend canvas/file input.
async function uploadSignatureImage(base64, publicIdPrefix, mimetype) {
  const matches = base64.match(/^data:(.+);base64,(.+)$/);
  const actualMimetype = mimetype || (matches ? matches[1] : "image/png");
  const rawBase64 = matches ? matches[2] : base64;
  const buffer = Buffer.from(rawBase64, "base64");

  const result = await uploadBufferToCloudinary(buffer, {
    folder: "gtdc-eppms/vouchers",
    public_id: `${publicIdPrefix}-${Date.now()}`,
    mimetype: actualMimetype,
  });
  return result.secure_url;
}

module.exports = {
  createVoucher,
  updateVoucher,
  updateClassification,
  batchUpdateClassification,
  deleteVoucher,
  getVoucherById,
  listVouchers,
  addLineItem,
  removeLineItem,
  submitForApproval,
  authoriseVoucher,
  approveVoucher,
  declineVoucher,
};