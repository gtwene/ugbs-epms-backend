const voucherService = require("../services/voucherService");

function hasFullVoucherAccess(user) {
  return (
    user.role === "SUPER_ADMIN" ||
    (user.permissions || []).includes("vouchers.view.all")
  );
}

async function create(req, res) {
  try {
    const voucher = await voucherService.createVoucher({
      type: req.body.type,
      entryType: req.body.entryType,
      date: req.body.date,
      payee: req.body.payee,
      details: req.body.details,
      preparedById: req.user.id,
    });
    res.status(201).json(voucher);
  } catch (err) {
    const message = err.code?.startsWith("P") ? "Couldn't create the voucher — please try again." : err.message;
    res.status(400).json({ error: message });
  }
}

async function update(req, res) {
  try {
    const voucher = await voucherService.updateVoucher({
      voucherId: req.params.id,
      actingEmployeeId: req.user.id,
      entryType: req.body.entryType,
      date: req.body.date,
      payee: req.body.payee,
      details: req.body.details,
    });
    res.json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    const result = await voucherService.deleteVoucher(req.params.id, req.user.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const is2FaVerified = req.isTwoFactorVerified !== false;
    const voucher = await voucherService.getVoucherById(req.params.id, is2FaVerified);
    const isParticipant =
      voucher.preparedById === req.user.id ||
      voucher.authoriserId === req.user.id ||
      voucher.approverId === req.user.id ||
      voucher.moneyRequest?.requestedById === req.user.id;
    if (!isParticipant && !hasFullVoucherAccess(req.user)) {
      return res.status(403).json({ error: "You don't have access to this voucher" });
    }
    res.json(voucher);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const is2FaVerified = req.isTwoFactorVerified !== false;
    const vouchers = await voucherService.listVouchers({
      actingEmployeeId: req.user.id,
      hasFullAccess: hasFullVoucherAccess(req.user),
      status: req.query.status,
      type: req.query.type,
      entryType: req.query.entryType,
      decryptSensitive: is2FaVerified,
    });
    res.json(vouchers);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function addLineItem(req, res) {
  try {
    const voucher = await voucherService.addLineItem({
      voucherId: req.params.id,
      actingEmployeeId: req.user.id,
      description: req.body.description,
      amount: req.body.amount,
    });
    res.status(201).json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function removeLineItem(req, res) {
  try {
    const voucher = await voucherService.removeLineItem({
      voucherId: req.params.id,
      lineItemId: req.params.lineItemId,
      actingEmployeeId: req.user.id,
    });
    res.json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function submit(req, res) {
  try {
    const voucher = await voucherService.submitForApproval({
      voucherId: req.params.id,
      actingEmployeeId: req.user.id,
      authoriserId: req.body.authoriserId,
      approverId: req.body.approverId,
      signatureText: req.body.signatureText,
      signatureImageBase64: req.body.signatureImageBase64,
      amountInWords: req.body.amountInWords,
    });
    const actorName = req.user?.name || req.user?.firstName || "Officer";
    const actorRole = req.user?.role || "OFFICER";
    const amountStr = Number(voucher.netAmount || voucher.grossAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 });
    req.auditAction = "SUBMIT";
    req.auditModule = "VOUCHERS";
    req.auditEntityId = String(voucher.id);
    req.auditDescription = `${actorName} (${actorRole}) submitted Payment Voucher #${voucher.voucherNumber} for approval (Payee: "${voucher.payeeName}", Amount: GHS ${amountStr})`;
    req.auditDetails = {
      voucherId: voucher.id,
      voucherNumber: voucher.voucherNumber,
      payeeName: voucher.payeeName,
      department: voucher.department,
      amount: voucher.netAmount || voucher.grossAmount,
    };
    res.json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function authorise(req, res) {
  try {
    const voucher = await voucherService.authoriseVoucher({
      voucherId: req.params.id,
      actingEmployeeId: req.user.id,
      signatureText: req.body.signatureText,
      signatureImageBase64: req.body.signatureImageBase64,
    });
    const actorName = req.user?.name || req.user?.firstName || "Authorised Officer";
    const actorRole = req.user?.role || "AUTHORISER";
    const amountStr = Number(voucher.netAmount || voucher.grossAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 });
    req.auditAction = "AUTHORISE";
    req.auditModule = "VOUCHERS";
    req.auditEntityId = String(voucher.id);
    req.auditDescription = `${actorName} (${actorRole}) authorised Payment Voucher #${voucher.voucherNumber} (Payee: "${voucher.payeeName}", Amount: GHS ${amountStr})`;
    req.auditDetails = {
      voucherId: voucher.id,
      voucherNumber: voucher.voucherNumber,
      payeeName: voucher.payeeName,
      department: voucher.department,
      amount: voucher.netAmount || voucher.grossAmount,
    };
    res.json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function approve(req, res) {
  try {
    const voucher = await voucherService.approveVoucher({
      voucherId: req.params.id,
      actingEmployeeId: req.user.id,
      signatureText: req.body.signatureText,
      signatureImageBase64: req.body.signatureImageBase64,
      chequeNumber: req.body.chequeNumber,
      chequeImageBase64: req.body.chequeImageBase64,
      chequeImageMimetype: req.body.chequeImageMimetype,
      transferBankOrMerchant: req.body.transferBankOrMerchant,
      transferAccountNumber: req.body.transferAccountNumber,
      transferReference: req.body.transferReference,
      transferReceiptBase64: req.body.transferReceiptBase64,
      transferReceiptMimetype: req.body.transferReceiptMimetype,
    });
    const actorName = req.user?.name || req.user?.firstName || "Approving Officer";
    const actorRole = req.user?.role || "APPROVER";
    const amountStr = Number(voucher.netAmount || voucher.grossAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 });
    req.auditAction = "APPROVE";
    req.auditModule = "VOUCHERS";
    req.auditEntityId = String(voucher.id);
    req.auditDescription = `${actorName} (${actorRole}) approved Payment Voucher #${voucher.voucherNumber} (Payee: "${voucher.payeeName}", Amount: GHS ${amountStr})`;
    req.auditDetails = {
      voucherId: voucher.id,
      voucherNumber: voucher.voucherNumber,
      payeeName: voucher.payeeName,
      department: voucher.department,
      amount: voucher.netAmount || voucher.grossAmount,
      paymentMethod: voucher.paymentMethod,
      chequeNumber: req.body.chequeNumber || null,
      transferReference: req.body.transferReference || null,
    };
    res.json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function decline(req, res) {
  try {
    const voucher = await voucherService.declineVoucher({
      voucherId: req.params.id,
      actingEmployeeId: req.user.id,
      reason: req.body.reason,
    });
    const actorName = req.user?.name || req.user?.firstName || "Officer";
    const actorRole = req.user?.role || "OFFICER";
    req.auditAction = "REJECT";
    req.auditModule = "VOUCHERS";
    req.auditEntityId = String(voucher.id);
    req.auditDescription = `${actorName} (${actorRole}) declined Payment Voucher #${voucher.voucherNumber} (Payee: "${voucher.payeeName}") [Reason: "${req.body.reason || "None specified"}"]`;
    req.auditDetails = {
      voucherId: voucher.id,
      voucherNumber: voucher.voucherNumber,
      payeeName: voucher.payeeName,
      declineReason: req.body.reason,
    };
    res.json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateClassification(req, res) {
  try {
    const voucher = await voucherService.updateClassification({
      voucherId: req.params.id,
      entryType: req.body.entryType,
    });
    res.json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function batchUpdateClassification(req, res) {
  try {
    const result = await voucherService.batchUpdateClassification({
      voucherIds: req.body.voucherIds,
      entryType: req.body.entryType,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  create,
  update,
  updateClassification,
  batchUpdateClassification,
  remove,
  getOne,
  list,
  addLineItem,
  removeLineItem,
  submit,
  authorise,
  approve,
  decline,
};