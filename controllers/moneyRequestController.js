const moneyRequestService = require("../services/moneyRequestService");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");

async function create(req, res) {
  try {
    const request = await moneyRequestService.createRequest({
      requestedById: req.user.id,
      purpose: req.body.purpose,
      lineItems: req.body.lineItems,
    });
    const actorName = req.user?.name || req.user?.firstName || "Staff Member";
    const actorRole = req.user?.role || "EMPLOYEE";
    const totalAmount = (req.body.lineItems || []).reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const amountStr = totalAmount.toLocaleString("en-US", { minimumFractionDigits: 2 });
    req.auditAction = "CREATE";
    req.auditModule = "IMPREST";
    req.auditEntityId = String(request.id);
    req.auditDescription = `${actorName} (${actorRole}) submitted Money Request #${request.id} for "${req.body.purpose}" (Total: GHS ${amountStr})`;
    req.auditDetails = {
      requestId: request.id,
      purpose: req.body.purpose,
      totalAmount,
      lineItemCount: (req.body.lineItems || []).length,
      lineItems: req.body.lineItems,
    };
    res.status(201).json(request);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// Multipart upload -> Cloudinary, same pattern as task evidence. Can be
// called once per document — attach several by calling it again.
async function uploadAttachment(req, res) {
  try {
    if (!req.file) throw new Error("No file provided");
    const requestId = req.params.id;

    const result = await uploadBufferToCloudinary(req.file.buffer, {
      folder: "ugbs-eppms/money-request-attachments",
      public_id: `money-request-${requestId}-${Date.now()}`,
      mimetype: req.file.mimetype,
    });

    const updated = await moneyRequestService.addAttachment({
      requestId,
      actingEmployeeId: req.user.id,
      fileUrl: result.secure_url,
      fileName: req.file.originalname,
      fileType: req.file.mimetype,
    });
    res.status(201).json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listMine(req, res) {
  try {
    const requests = await moneyRequestService.listMine(req.user.id);
    res.json(requests);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listPending(req, res) {
  try {
    const requests = await moneyRequestService.listPending();
    res.json(requests);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function decline(req, res) {
  try {
    const request = await moneyRequestService.declineRequest({
      requestId: req.params.id,
      reason: req.body.reason,
      actingEmployeeId: req.user.id,
    });
    res.json(request);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function convert(req, res) {
  try {
    const voucher = await moneyRequestService.convertToVoucher({
      requestId: req.params.id,
      type: req.body.type,
      entryType: req.body.entryType,
      date: req.body.date,
      actingEmployeeId: req.user.id,
    });
    res.status(201).json(voucher);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { create, listMine, listPending, decline, convert, uploadAttachment };