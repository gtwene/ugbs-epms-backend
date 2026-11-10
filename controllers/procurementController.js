const procurementService = require("../services/procurementService");

async function list(req, res) {
  try {
    const permissions = req.user.role === "SUPER_ADMIN"
      ? ["procurement.manage", "vouchers.create"]
      : req.user.permissions || [];
    res.json(await procurementService.listRequests({
      employeeId: req.user.id,
      permissions,
    }));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function create(req, res) {
  try {
    const request = await procurementService.createRequest({
      ...req.body,
      requestedById: req.user.id,
    });
    req.auditAction = "CREATE";
    req.auditModule = "PROCUREMENT";
    req.auditEntityId = String(request.id);
    req.auditDescription = `${req.user.firstName || "Staff member"} submitted procurement request ${request.requestNumber}.`;
    req.auditDetails = { requestNumber: request.requestNumber, title: request.title };
    res.status(201).json(request);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function listSuppliers(req, res) {
  try {
    res.json(await procurementService.getSuppliers());
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function upsertSupplier(req, res) {
  try {
    res.json(await procurementService.upsertSupplier(req.body));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function upsertQuotation(req, res) {
  try {
    const quotation = await procurementService.upsertQuotation({
      ...req.body,
      procurementRequestId: req.params.id,
      submittedById: req.user.id,
    });
    req.auditAction = "UPDATE";
    req.auditModule = "PROCUREMENT";
    req.auditEntityId = String(req.params.id);
    req.auditDescription = `Supplier quotation ${quotation.quoteNumber || quotation.invoiceNumber} saved for procurement request ${req.params.id}.`;
    req.auditDetails = {
      quotationId: quotation.id,
      supplierId: quotation.supplierId,
      quotedPrice: quotation.quotedPrice,
      paymentTerm: quotation.paymentTerm,
    };
    res.json(quotation);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function award(req, res) {
  try {
    const request = await procurementService.awardAndSubmit({
      procurementRequestId: req.params.id,
      quotationId: req.body.quotationId,
    });
    req.auditAction = "SUBMIT";
    req.auditModule = "PROCUREMENT";
    req.auditEntityId = String(request.id);
    req.auditDescription = `${request.requestNumber} was awarded and sent to the Accountant.`;
    req.auditDetails = {
      requestNumber: request.requestNumber,
      supplier: request.selectedQuotation.supplier.name,
      quotedPrice: request.selectedQuotation.quotedPrice,
    };
    res.json(request);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function createVoucher(req, res) {
  try {
    const voucher = await procurementService.createVoucherFromRequest({
      procurementRequestId: req.params.id,
      actingEmployeeId: req.user.id,
      type: req.body.type,
    });
    req.auditAction = "CREATE";
    req.auditModule = "PROCUREMENT";
    req.auditEntityId = String(req.params.id);
    req.auditDescription = `Payment voucher ${voucher.pvNumber} was raised for procurement request ${req.params.id}.`;
    req.auditDetails = { voucherId: voucher.id, pvNumber: voucher.pvNumber };
    res.status(201).json(voucher);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function recordDelivery(req, res) {
  try {
    const request = await procurementService.recordDelivery({
      procurementRequestId: req.params.id,
      ...req.body,
    });
    req.auditAction = "UPDATE";
    req.auditModule = "PROCUREMENT";
    req.auditEntityId = String(request.id);
    req.auditDescription = `Delivery and inspection recorded for procurement request ${request.requestNumber}.`;
    req.auditDetails = {
      deliveryOnTime: request.deliveryOnTime,
      inspectionPassed: request.inspectionPassed,
      inspectionQualityRating: request.inspectionQualityRating,
    };
    res.json(request);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

async function complete(req, res) {
  try {
    const request = await procurementService.completeRequest({
      procurementRequestId: req.params.id,
    });
    req.auditAction = "COMPLETE";
    req.auditModule = "PROCUREMENT";
    req.auditEntityId = String(request.id);
    req.auditDescription = `Procurement request ${request.requestNumber} was completed.`;
    res.json(request);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
}

module.exports = {
  list,
  create,
  listSuppliers,
  upsertSupplier,
  upsertQuotation,
  award,
  createVoucher,
  recordDelivery,
  complete,
};
