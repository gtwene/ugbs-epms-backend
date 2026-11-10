const documentService = require("../services/documentService");

async function upload(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file was attached to the request." });
    }

    let recipientIds = [];
    if (req.body.recipientIds) {
      if (Array.isArray(req.body.recipientIds)) {
        recipientIds = req.body.recipientIds;
      } else if (typeof req.body.recipientIds === "string") {
        try {
          recipientIds = JSON.parse(req.body.recipientIds);
        } catch (e) {
          recipientIds = req.body.recipientIds.split(",").map((s) => s.trim());
        }
      }
    }

    const isPrivate = req.body.isPrivate === "true" || req.body.isPrivate === true;
    const isEncrypted = req.body.isEncrypted === "true" || req.body.isEncrypted === true;

    const doc = await documentService.uploadAndShareDocument({
      title: req.body.title,
      description: req.body.description,
      category: req.body.category,
      file: req.file,
      senderId: req.user.id,
      isAllStaff: req.body.isAllStaff === "true" || req.body.isAllStaff === true,
      departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
      recipientIds,
      isPrivate,
      isEncrypted,
    });

    // Setup Audit Trail
    req.auditAction = "CREATE";
    req.auditModule = "DOCUMENTS";
    req.auditEntityId = String(doc.id);
    req.auditDescription = `${req.user?.firstName || "User"} uploaded ${isPrivate ? "private vault" : "shared"} document "${doc.title}"`;
    req.auditDetails = {
      title: doc.title,
      fileName: doc.fileName,
      category: doc.category,
      isAllStaff: doc.isAllStaff,
      isPrivate: doc.isPrivate,
      isEncrypted: doc.isEncrypted,
      departmentId: doc.departmentId,
      recipientsCount: doc.recipients?.length || 0,
    };

    res.status(201).json(doc);
  } catch (err) {
    console.error("Document upload error:", err);
    res.status(400).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const isSuperAdmin = ["SUPER_ADMIN", "CEO"].includes(req.user.role);
    const result = await documentService.listDocuments({
      employeeId: req.user.id,
      isSuperAdmin,
      tab: req.query.tab || "received",
      category: req.query.category,
      search: req.query.search,
    });

    res.json(result);
  } catch (err) {
    console.error("Document list error:", err);
    res.status(400).json({ error: err.message });
  }
}

async function getOne(req, res) {
  try {
    const isSuperAdmin = ["SUPER_ADMIN", "CEO"].includes(req.user.role);
    const doc = await documentService.getDocumentById({
      id: req.params.id,
      employeeId: req.user.id,
      isSuperAdmin,
    });

    res.json(doc);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
}

async function markRead(req, res) {
  try {
    const record = await documentService.markAsRead({
      documentId: req.params.id,
      employeeId: req.user.id,
    });

    res.json(record);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    const isSuperAdmin = req.user.role === "SUPER_ADMIN";
    await documentService.deleteDocument({
      id: req.params.id,
      employeeId: req.user.id,
      isSuperAdmin,
    });

    req.auditAction = "DELETE";
    req.auditModule = "DOCUMENTS";
    req.auditEntityId = String(req.params.id);
    req.auditDescription = `${req.user?.firstName || "User"} deleted document ID #${req.params.id}`;

    res.json({ message: "Document successfully deleted." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function download(req, res) {
  try {
    const isSuperAdmin = ["SUPER_ADMIN", "CEO"].includes(req.user.role);
    const doc = await documentService.getDocumentById({
      id: req.params.id,
      employeeId: req.user.id,
      isSuperAdmin,
    });

    if (!doc || !doc.fileUrl) {
      return res.status(404).json({ error: "Document not found." });
    }

    const fileResponse = await fetch(doc.fileUrl);
    if (!fileResponse.ok) {
      return res.status(502).json({ error: "Failed to download document from storage." });
    }

    const contentType = doc.isEncrypted ? "application/octet-stream" : (doc.fileType || "application/octet-stream");
    res.setHeader("Content-Type", contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(doc.fileName)}"`
    );

    const arrayBuffer = await fileResponse.arrayBuffer();
    res.send(Buffer.from(arrayBuffer));
  } catch (err) {
    console.error("Document download error:", err);
    res.status(403).json({ error: err.message });
  }
}

module.exports = {
  upload,
  list,
  getOne,
  download,
  markRead,
  remove,
};

