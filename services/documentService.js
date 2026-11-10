const prisma = require("../config/prisma");
const { uploadBufferToCloudinary } = require("../utils/cloudinaryUpload");
const notificationService = require("./notificationService");

function formatDocumentPayload(doc, currentEmpId = null) {
  if (!doc) return doc;
  const userRecipientRecord = currentEmpId
    ? doc.recipients?.find((r) => r.recipientId === currentEmpId)
    : null;

  return {
    ...doc,
    sender: doc.sender
      ? {
          ...doc.sender,
          role: doc.sender.role?.name || doc.sender.role || null,
        }
      : null,
    recipients: (doc.recipients || []).map((r) => ({
      ...r,
      recipient: r.recipient
        ? {
            ...r.recipient,
            role: r.recipient.role?.name || r.recipient.role || null,
          }
        : null,
    })),
    ...(currentEmpId !== null && {
      isRead: userRecipientRecord ? userRecipientRecord.isRead : false,
      readAt: userRecipientRecord ? userRecipientRecord.readAt : null,
      recipientCount: doc.recipients ? doc.recipients.length : 0,
    }),
  };
}

/**
 * Upload a document and share it with colleagues, a department, or all staff.
 * Super Admin will have visibility across all documents.
 */
async function uploadAndShareDocument({
  title,
  description,
  category = "GENERAL",
  file,
  senderId,
  isAllStaff = false,
  departmentId = null,
  recipientIds = [],
  isPrivate = false,
  isEncrypted = false,
}) {
  if (!file) throw new Error("No file provided for upload.");
  if (!title || !title.trim()) throw new Error("Document title is required.");
  if (!senderId) throw new Error("Sender information is required.");

  const parsedIsPrivate = isPrivate === true || isPrivate === "true";
  const parsedIsEncrypted = isEncrypted === true || isEncrypted === "true";

  const sender = await prisma.employee.findUnique({
    where: { id: Number(senderId) },
    select: { id: true, firstName: true, lastName: true, role: true, departmentId: true },
  });
  if (!sender) throw new Error("Sender employee record not found.");

  // Upload to Cloudinary
  const uploadResult = await uploadBufferToCloudinary(file.buffer, {
    folder: parsedIsPrivate ? "ugbs-eppms/vault" : "ugbs-eppms/documents",
    public_id: `doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    mimetype: parsedIsEncrypted ? "application/octet-stream" : file.mimetype,
  });

  const parsedIsAllStaff = !parsedIsPrivate && (isAllStaff === true || isAllStaff === "true");
  const parsedDeptId = !parsedIsPrivate && departmentId ? Number(departmentId) : null;

  // Resolve target recipients (private documents have no recipients)
  let targetRecipientIds = [];

  if (!parsedIsPrivate) {
    if (parsedIsAllStaff) {
      const allEmployees = await prisma.employee.findMany({
        where: {
          active: true,
          id: { not: Number(senderId) },
        },
        select: { id: true },
      });
      targetRecipientIds = allEmployees.map((e) => e.id);
    } else if (parsedDeptId) {
      const deptEmployees = await prisma.employee.findMany({
        where: {
          departmentId: parsedDeptId,
          active: true,
          id: { not: Number(senderId) },
        },
        select: { id: true },
      });
      targetRecipientIds = deptEmployees.map((e) => e.id);
    } else if (Array.isArray(recipientIds) && recipientIds.length > 0) {
      // Parse list of IDs
      const parsedList = recipientIds
        .map((id) => Number(id))
        .filter((id) => !isNaN(id) && id > 0 && id !== Number(senderId));
      targetRecipientIds = Array.from(new Set(parsedList));
    }
  }

  // Create the SharedDocument
  const sharedDoc = await prisma.sharedDocument.create({
    data: {
      title: title.trim(),
      description: description ? description.trim() : null,
      category: parsedIsPrivate ? "VAULT" : (category || "GENERAL"),
      fileUrl: uploadResult.secure_url,
      fileName: file.originalname || "document",
      fileType: file.mimetype || uploadResult.resource_type,
      fileSize: file.size || uploadResult.bytes || null,
      isAllStaff: parsedIsAllStaff,
      isPrivate: parsedIsPrivate,
      isEncrypted: parsedIsEncrypted,
      departmentId: parsedDeptId,
      senderId: Number(senderId),
      recipients: {
        create: targetRecipientIds.map((rId) => ({
          recipientId: rId,
          isRead: false,
        })),
      },
    },
    include: {
      sender: {
        select: { id: true, firstName: true, lastName: true, role: true },
      },
      department: {
        select: { id: true, name: true },
      },
      recipients: {
        include: {
          recipient: {
            select: { id: true, firstName: true, lastName: true, role: true, email: true },
          },
        },
      },
    },
  });

  // Notify recipients in background (do not block creation; never notify for private docs)
  if (!parsedIsPrivate && targetRecipientIds.length > 0) {
    const senderFullName = `${sender.firstName} ${sender.lastName}`.trim();
    const notifyPromises = targetRecipientIds.map((rId) =>
      notificationService
        .notify(
          rId,
          `Document Shared: ${title.trim()}`,
          `${senderFullName} shared "${title.trim()}" with you.`
        )
        .catch((err) => console.error(`Failed to notify recipient ${rId}:`, err.message))
    );
    Promise.allSettled(notifyPromises);
  }

  return formatDocumentPayload(sharedDoc);
}

/**
 * List documents accessible to the employee or all documents for Super Admin.
 */
async function listDocuments({
  employeeId,
  isSuperAdmin = false,
  tab = "received", // 'received' | 'sent' | 'all' | 'vault'
  category,
  search,
}) {
  const currentEmpId = Number(employeeId);
  const currentEmp = await prisma.employee.findUnique({
    where: { id: currentEmpId },
    select: { id: true, departmentId: true, role: true },
  });

  // Build where conditions
  const whereConditions = {};

  if (category && category !== "ALL") {
    whereConditions.category = category;
  }

  if (search && search.trim()) {
    const q = search.trim();
    whereConditions.OR = [
      { title: { contains: q } },
      { description: { contains: q } },
      { fileName: { contains: q } },
      { sender: { firstName: { contains: q } } },
      { sender: { lastName: { contains: q } } },
    ];
  }

  let finalWhere = { ...whereConditions };

  if (tab === "vault") {
    // Only current user's private documents
    finalWhere.senderId = currentEmpId;
    finalWhere.isPrivate = true;
  } else if (tab === "sent") {
    finalWhere.senderId = currentEmpId;
    finalWhere.isPrivate = false;
  } else if (tab === "all") {
    // Super Admin master view across all documents in organization
    if (!isSuperAdmin) {
      throw new Error("Only Super Administrators have access to view all company documents.");
    }
    // Organization view NEVER exposes other users' private vaults
    finalWhere.OR = [
      { isPrivate: false },
      { senderId: currentEmpId, isPrivate: true },
    ];
  } else {
    // tab === 'received' (Default)
    const receivedFilters = [
      { recipients: { some: { recipientId: currentEmpId } } },
      { isAllStaff: true },
    ];

    if (currentEmp?.departmentId) {
      receivedFilters.push({ departmentId: currentEmp.departmentId });
    }

    finalWhere.isPrivate = false;
    finalWhere.AND = [
      ...(finalWhere.AND || []),
      {
        OR: receivedFilters,
      },
      { senderId: { not: currentEmpId } },
    ];
  }

  const documents = await prisma.sharedDocument.findMany({
    where: finalWhere,
    include: {
      sender: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          role: true,
          email: true,
          department: { select: { id: true, name: true } },
        },
      },
      department: {
        select: { id: true, name: true },
      },
      recipients: {
        include: {
          recipient: {
            select: { id: true, firstName: true, lastName: true, role: true, email: true },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // Calculate quick statistics for tab badges
  const receivedCountPromise = prisma.sharedDocument.count({
    where: {
      isPrivate: false,
      OR: [
        { recipients: { some: { recipientId: currentEmpId } } },
        { isAllStaff: true },
        ...(currentEmp?.departmentId ? [{ departmentId: currentEmp.departmentId }] : []),
      ],
      senderId: { not: currentEmpId },
    },
  });

  const sentCountPromise = prisma.sharedDocument.count({
    where: { senderId: currentEmpId, isPrivate: false },
  });

  const vaultCountPromise = prisma.sharedDocument.count({
    where: { senderId: currentEmpId, isPrivate: true },
  });

  const unreadCountPromise = prisma.documentRecipient.count({
    where: {
      recipientId: currentEmpId,
      isRead: false,
      document: { isPrivate: false },
    },
  });

  const totalOrgCountPromise = isSuperAdmin
    ? prisma.sharedDocument.count({ where: { isPrivate: false } })
    : Promise.resolve(0);

  const [receivedCount, sentCount, vaultCount, unreadCount, totalOrgCount] = await Promise.all([
    receivedCountPromise,
    sentCountPromise,
    vaultCountPromise,
    unreadCountPromise,
    totalOrgCountPromise,
  ]);

  // Format documents with read flag for the current viewer
  const formattedDocs = documents.map((doc) => formatDocumentPayload(doc, currentEmpId));

  return {
    documents: formattedDocs,
    counts: {
      received: receivedCount,
      sent: sentCount,
      vault: vaultCount,
      unread: unreadCount,
      totalOrg: totalOrgCount,
    },
  };
}

/**
 * Get a single document with permission check
 */
async function getDocumentById({ id, employeeId, isSuperAdmin = false }) {
  const currentEmpId = Number(employeeId);
  const currentEmp = await prisma.employee.findUnique({
    where: { id: currentEmpId },
    select: { id: true, departmentId: true, role: true },
  });

  const doc = await prisma.sharedDocument.findUnique({
    where: { id: Number(id) },
    include: {
      sender: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          role: true,
          email: true,
          department: { select: { id: true, name: true } },
        },
      },
      department: {
        select: { id: true, name: true },
      },
      recipients: {
        include: {
          recipient: {
            select: { id: true, firstName: true, lastName: true, role: true, email: true },
          },
        },
      },
    },
  });

  if (!doc) throw new Error("Document not found.");

  // Access validation:
  if (doc.isPrivate) {
    if (doc.senderId !== currentEmpId) {
      throw new Error("Access denied. This is a private encrypted document belonging solely to its owner.");
    }
  } else {
    const isSender = doc.senderId === currentEmpId;
    const isRecipient = doc.recipients.some((r) => r.recipientId === currentEmpId);
    const isDeptMember = doc.departmentId && currentEmp?.departmentId === doc.departmentId;
    const isAllowed = isSuperAdmin || isSender || isRecipient || doc.isAllStaff || isDeptMember;

    if (!isAllowed) {
      throw new Error("You do not have permission to view or download this document.");
    }
  }

  // Auto-mark as read if viewing as recipient
  if (!doc.isPrivate && doc.recipients.some((r) => r.recipientId === currentEmpId)) {
    await prisma.documentRecipient.updateMany({
      where: {
        documentId: doc.id,
        recipientId: currentEmpId,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });
  }

  return formatDocumentPayload(doc, currentEmpId);
}

/**
 * Mark a document as read by an employee
 */
async function markAsRead({ documentId, employeeId }) {
  const docId = Number(documentId);
  const empId = Number(employeeId);

  const existing = await prisma.documentRecipient.findUnique({
    where: {
      documentId_recipientId: {
        documentId: docId,
        recipientId: empId,
      },
    },
  });

  if (existing) {
    return prisma.documentRecipient.update({
      where: {
        documentId_recipientId: {
          documentId: docId,
          recipientId: empId,
        },
      },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });
  } else {
    // If it was an all-staff doc or dept doc, create recipient read confirmation
    return prisma.documentRecipient.create({
      data: {
        documentId: docId,
        recipientId: empId,
        isRead: true,
        readAt: new Date(),
      },
    });
  }
}

/**
 * Delete a document.
 * Only the original uploader or a Super Admin can delete a document (private vault only by owner).
 */
async function deleteDocument({ id, employeeId, isSuperAdmin = false }) {
  const doc = await prisma.sharedDocument.findUnique({
    where: { id: Number(id) },
  });

  if (!doc) throw new Error("Document not found.");

  if (doc.isPrivate && doc.senderId !== Number(employeeId)) {
    throw new Error("Only the owner can delete this private vault document.");
  }

  if (!doc.isPrivate && !isSuperAdmin && doc.senderId !== Number(employeeId)) {
    throw new Error("Only the uploader or a Super Administrator can delete this document.");
  }

  return prisma.sharedDocument.delete({
    where: { id: Number(id) },
  });
}


module.exports = {
  uploadAndShareDocument,
  listDocuments,
  getDocumentById,
  markAsRead,
  deleteDocument,
};
