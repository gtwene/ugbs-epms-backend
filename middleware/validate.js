const { z } = require("zod");

const schemas = {
  logCorrespondence: z.object({
    direction: z.enum(["INCOMING", "OUTGOING"]),
    channel: z.enum(["CALL", "LETTER", "WALK_IN"]),
    priority: z.enum(["URGENT", "REGULAR"]).optional(),
    subject: z.string().min(1),
    details: z.string().optional(),
    fromOrTo: z.string().min(1),
  }),

  updateCorrespondence: z.object({
    direction: z.enum(["INCOMING", "OUTGOING"]).optional(),
    channel: z.enum(["CALL", "LETTER", "WALK_IN"]).optional(),
    priority: z.enum(["URGENT", "REGULAR"]).optional(),
    subject: z.string().min(1).optional(),
    details: z.string().optional(),
    fromOrTo: z.string().min(1).optional(),
  }),

  assignCorrespondence: z.object({
    targetEmployeeId: z.number().int(),
    dueDate: z.string().optional(),
  }),

  createScheduleItem: z.object({
    title: z.string().min(1),
    scheduledAt: z.string(),
    location: z.string().optional(),
    notes: z.string().optional(),
  }),

  updateScheduleItem: z.object({
    title: z.string().min(1).optional(),
    scheduledAt: z.string().optional(),
    location: z.string().optional(),
    notes: z.string().optional(),
  }),

  visitorCheckIn: z.object({
    visitorName: z.string().min(1),
    organization: z.string().optional(),
    purpose: z.string().optional(),
    hostEmployeeId: z.number().int().optional(),
  }),

  createMoneyRequest: z.object({
    purpose: z.string().min(1),
    lineItems: z
      .array(
        z.object({
          description: z.string().min(1),
          amount: z.number().positive(),
        })
      )
      .min(1, "At least one line item is required"),
  }),

  declineMoneyRequest: z.object({
    reason: z.string().optional(),
  }),

  convertMoneyRequest: z.object({
    type: z.enum(["CHEQUE", "CASH", "TRANSFER"]),
    entryType: z.enum(["DEBIT", "CREDIT"]).optional(),
    date: z.string().min(1),
  }),

  createProcurementRequest: z.object({
    title: z.string().trim().min(1).max(180),
    justification: z.string().trim().min(1).max(5000),
    requiredByDate: z.string().optional(),
    lineItems: z.array(z.object({
      category: z.enum([
        "STATIONERY",
        "UTILITIES",
        "TOILETRIES",
        "OFFICE_FURNITURE",
        "FIXTURES_AND_FURNISHINGS",
        "OFFICE_EQUIPMENT",
        "EQUIPMENT_SERVICING",
        "OTHER",
      ]),
      description: z.string().trim().min(1).max(500),
      quantity: z.number().positive().max(100000),
    }).strict()).min(1).max(100),
  }).strict(),

  upsertProcurementSupplier: z.object({
    name: z.string().trim().min(1).max(180),
    goodsServices: z.string().trim().min(1).max(2000),
    contactName: z.string().trim().max(180).nullable().optional(),
    contactPhone: z.string().trim().max(300).nullable().optional(),
  }).strict(),

  upsertSupplierQuotation: z.object({
    supplierId: z.number().int().positive(),
    quoteNumber: z.string().trim().max(100).nullable().optional(),
    quotedPrice: z.number().positive(),
    qualityRating: z.number().int().min(1).max(5),
    qualityNotes: z.string().trim().min(1).max(2000),
    deliveryDays: z.number().int().min(0).max(3650),
    deliveryNotes: z.string().trim().max(2000).nullable().optional(),
    installationIncluded: z.boolean(),
    afterSalesService: z.string().trim().max(2000).nullable().optional(),
    invoiceNumber: z.string().trim().min(1).max(100),
    invoiceDate: z.string().min(1),
    invoiceValidUntil: z.string().min(1),
    paymentTerm: z.enum(["MOBILIZATION", "FULL_AFTER_EXECUTION"]),
    mobilizationAmount: z.number().positive().nullable().optional(),
    evaluationNotes: z.string().trim().max(2000).nullable().optional(),
  }).strict(),

  awardProcurementRequest: z.object({
    quotationId: z.number().int().positive(),
  }).strict(),

  recordProcurementDelivery: z.object({
    deliveredAt: z.string().min(1),
    deliveryNotes: z.string().trim().min(1).max(5000),
    inspectionPassed: z.boolean(),
    inspectionQualityRating: z.number().int().min(1).max(5),
    inspectionNotes: z.string().trim().min(1).max(5000),
    installationCompleted: z.boolean().nullable().optional(),
    afterSalesNotes: z.string().trim().max(5000).nullable().optional(),
  }).strict(),

  createProcurementVoucher: z.object({
    type: z.enum(["CHEQUE", "CASH", "TRANSFER"]),
  }).strict(),

  createNotice: z.object({
    scope: z.enum(["STAFF", "BOARD"]),
    title: z.string().min(1),
    body: z.string().min(1),
    category: z.string().optional(),
    expiresAt: z.string().optional(),
  }),

  updateNotice: z.object({
    title: z.string().min(1).optional(),
    body: z.string().min(1).optional(),
    category: z.string().optional(),
    expiresAt: z.string().nullable().optional(),
  }),

  submitNotice: z.object({
    approverEmployeeId: z.number().int().optional(),
    approverBoardMemberId: z.number().int().optional(),
  }),
  createVoucher: z.object({
    type: z.enum(["CHEQUE", "CASH", "TRANSFER"]),
    entryType: z.enum(["DEBIT", "CREDIT"]).optional(),
    date: z.string().min(1),
    payee: z.string().min(1),
    details: z.string().optional(),
  }),

  updateVoucher: z.object({
    entryType: z.enum(["DEBIT", "CREDIT"]).optional(),
    date: z.string().optional(),
    payee: z.string().min(1).optional(),
    details: z.string().optional(),
  }),

  updateVoucherClassification: z.object({
    entryType: z.enum(["DEBIT", "CREDIT"]),
  }),

  batchUpdateVoucherClassification: z.object({
    voucherIds: z.array(z.number().int()).min(1),
    entryType: z.enum(["DEBIT", "CREDIT"]),
  }),

  addVoucherLineItem: z.object({
    description: z.string().min(1),
    amount: z.number().positive(),
  }),

  submitVoucher: z.object({
    authoriserId: z.number().int(),
    approverId: z.number().int(),
    signatureText: z.string().optional(),
    signatureImageBase64: z.string().optional(),
    amountInWords: z.string().optional(),
  }),

  authoriseVoucher: z.object({
    signatureText: z.string().optional(),
    signatureImageBase64: z.string().optional(),
  }),

  approveVoucher: z.object({
    signatureText: z.string().optional(),
    signatureImageBase64: z.string().optional(),
    chequeNumber: z.string().optional(),
    chequeImageBase64: z.string().optional(),
    chequeImageMimetype: z.string().optional(),
    transferBankOrMerchant: z.string().optional(),
    transferAccountNumber: z.string().optional(),
    transferReference: z.string().optional(),
    transferReceiptBase64: z.string().optional(),
    transferReceiptMimetype: z.string().optional(),
  }),
  register: z.object({
    staffId: z.string().trim().optional(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    email: z.string().email(),
    role: z.string().min(1).optional(), // dynamic now — actual existence checked at the service layer
    departmentId: z.number().int().optional(),
    supervisorId: z.number().int().optional(),
    position: z.string().optional(),
  }),

  changePassword: z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8, "Password must be at least 8 characters"),
  }),

  login: z.object({
    email: z.string().email(),
    password: z.string().min(1),
  }),

  refreshToken: z.object({
    refreshToken: z.string().min(10),
  }),

  checkIn: z.object({
    officeLocationId: z.number().int().optional(),
    lat: z.number(),
    lng: z.number(),
    accuracy: z.number().optional(),
    note: z.string().optional(), // item 1
  }),

  checkOut: z.object({
    attendanceId: z.number().int(),
    lat: z.number(),
    lng: z.number(),
    accuracy: z.number().optional(),
    note: z.string().optional(), // item 1
  }),

  leaveRequest: z.object({
    type: z.enum(["ANNUAL", "SICK", "MATERNITY", "PATERNITY", "COMPASSIONATE", "UNPAID", "OTHER"]),
    startDate: z.string(),
    endDate: z.string(),
    reason: z.string().optional(),
    // approverIds no longer accepted — the chain is now built automatically
    // starting from the employee's immediate manager (item 7).
    evidenceUrl: z.string().optional(), // required by leaveService for SICK/COMPASSIONATE
    evidenceType: z.string().optional(),
  }),

  updateLeaveRequest: z.object({
    type: z.enum(["ANNUAL", "SICK", "MATERNITY", "PATERNITY", "COMPASSIONATE", "UNPAID", "OTHER"]).optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    reason: z.string().optional(),
    evidenceUrl: z.string().optional(),
    evidenceType: z.string().optional(),
  }),

  recommendLeave: z.object({
    forwardToEmployeeId: z.number().int(),
    comment: z.string().optional(),
  }),

  setAnnualLeaveDays: z.object({
    annualLeaveDays: z.number().int().min(0),
  }),

  createTask: z.object({
    title: z.string().min(1),
    description: z.string().optional(),
    dueDate: z.string().optional(),
    targetEmployeeId: z.number().int().optional(),
    designatedApproverId: z.number().int().optional(), // item 5
    projectId: z.number().int().optional(), // item 6/9
    resourcesNeeded: z.string().optional(), // item 10
    kpiTargetId: z.number().int().optional(),
    kpiTargetContribution: z.number().min(0).optional(),
  }),

  updateTask: z.object({
    title: z.string().min(1).optional(),
    description: z.string().nullable().optional(),
    dueDate: z.string().nullable().optional(),
    designatedApproverId: z.number().int().nullable().optional(),
    projectId: z.number().int().nullable().optional(),
    resourcesNeeded: z.string().nullable().optional(),
    kpiTargetId: z.number().int().nullable().optional(),
    kpiTargetContribution: z.number().min(0).nullable().optional(),
  }),

  submitTask: z.object({
    taskId: z.number().int(),
    // item 5: optional now — defaults to the task's designatedApprover if omitted
    verifierIds: z.array(z.number().int()).min(1, "At least one verifier is required").optional(),
  }),

  createProject: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    resourcesNeeded: z.string().optional(),
    targetAmount: z.number().positive().optional(), // fundraising-style projects
    committeeId: z.number().int().optional(), // item 14
    memberIds: z.array(z.number().int()).optional(),
    status: z.enum(["PIPELINE", "ACTIVE"]).optional(), // item 4
  }),

  updateProject: z.object({
    name: z.string().min(1).optional(),
    description: z.string().nullable().optional(),
    resourcesNeeded: z.string().nullable().optional(),
    targetAmount: z.number().positive().nullable().optional(),
    committeeId: z.number().int().nullable().optional(),
  }),

  pledgeContribution: z.object({
    amount: z.number().positive(),
    note: z.string().optional(),
  }),

  addProjectMember: z.object({
    employeeId: z.number().int(),
    role: z.enum(["LEADER", "MEMBER"]).optional(),
  }),

  reassignLeader: z.object({
    employeeId: z.number().int(),
  }),

  attendanceNote: z.object({
    note: z.string().min(1),
  }),

  addTaskUpdate: z.object({
    note: z.string().min(1).optional(),
    message: z.string().min(1).optional(),
  }).refine((data) => data.note || data.message, {
    message: "Either note or message must be provided",
  }),

  updateTaskProgress: z.object({
    progressPercent: z.number().int().min(0).max(100),
  }),

  approvalAct: z.object({
    approvalId: z.number().int(),
    decision: z.enum(["APPROVED", "REJECTED"]),
    comment: z.string().optional(),
  }),

  createKRA: z.object({
    employeeId: z.number().int(),
    name: z.string().min(1),
    description: z.string().optional(),
    weight: z.number().positive().max(100),
  }),

  updateKRA: z.object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    weight: z.number().positive().max(100).optional(),
  }),

  createKPI: z
    .object({
      name: z.string().min(1),
      description: z.string().optional(),
      weight: z.number().positive().optional(),
      kraId: z.number().int().optional(),
      weightInKra: z.number().positive().max(100).optional(),
      direction: z.enum(["HIGHER_IS_BETTER", "LOWER_IS_BETTER"]).optional(),
      rollupMethod: z.enum(["SUM", "AVERAGE"]).optional(),
      taskType: z.enum(["CHECKLIST", "NUMERIC", "CHECK_IN", "REPORT"]).optional(),
      isGating: z.boolean().optional(),
      gateType: z.enum(["CAP", "ESCALATE"]).optional(),
      gateCapPercent: z.number().min(0).max(100).optional(),
      includeInWeightedPool: z.boolean().optional(),
    })
    .refine((data) => !data.kraId || data.includeInWeightedPool === false || data.weightInKra !== undefined, {
      message: "Enter this KPI's weight within its KRA",
      path: ["weightInKra"],
    }),

  updateKPI: z
    .object({
      name: z.string().min(1).optional(),
      description: z.string().optional(),
      weight: z.number().positive().optional(),
      kraId: z.number().int().nullable().optional(),
      weightInKra: z.number().positive().max(100).nullable().optional(),
      direction: z.enum(["HIGHER_IS_BETTER", "LOWER_IS_BETTER"]).optional(),
      rollupMethod: z.enum(["SUM", "AVERAGE"]).optional(),
      taskType: z.enum(["CHECKLIST", "NUMERIC", "CHECK_IN", "REPORT"]).optional(),
      isGating: z.boolean().optional(),
      gateType: z.enum(["CAP", "ESCALATE"]).nullable().optional(),
      gateCapPercent: z.number().min(0).max(100).nullable().optional(),
      includeInWeightedPool: z.boolean().optional(),
    })
    .refine((data) => !data.kraId || data.includeInWeightedPool === false || data.weightInKra !== undefined, {
      message: "Enter this KPI's weight within its KRA",
      path: ["weightInKra"],
    }),

  setTarget: z.object({
    employeeId: z.number().int(),
    kpiId: z.number().int(),
    period: z.string().min(1),
    targetValue: z.number(),
  }),

  recordActual: z.object({
    targetId: z.number().int(),
    actualValue: z.number(),
  }),

  // --- Board Governance Module ---

  createBoardMember: z.object({
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    email: z.string().email(),
    phone: z.string().optional(),
    title: z.string().optional(),
    roleName: z.string().optional(), // e.g. "BOARD_CHAIRMAN" — grants real authority
    appointedDate: z.string().optional(),
    tenureEndDate: z.string().optional(),
    bio: z.string().optional(),
    employeeId: z.number().int().optional(),
  }),

  boardLogin: z.object({
    email: z.string().email(),
    password: z.string().min(1),
  }),

  conflictOfInterest: z.object({
    description: z.string().min(1),
    decisionId: z.number().int().optional(),
  }),

  createCommittee: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
  }),

  addCommitteeMember: z.object({
    boardMemberId: z.number().int(),
    role: z.enum(["CHAIRPERSON", "VICE_CHAIRPERSON", "MEMBER", "SECRETARY"]).optional(),
  }),

  // item 15: the committee's own chairperson reassigning a member's role.
  updateCommitteeMemberRole: z.object({
    role: z.enum(["CHAIRPERSON", "VICE_CHAIRPERSON", "MEMBER", "SECRETARY"]),
  }),

  createBoardMeeting: z.object({
    title: z.string().min(1),
    scope: z.enum(["BOARD", "COMMITTEE"]).optional(),
    committeeId: z.number().int().optional(),
    scheduledAt: z.string(),
    location: z.string().optional(),
    mode: z.enum(["IN_PERSON", "VIRTUAL", "HYBRID"]).optional(),
    meetingLink: z.string().url().optional(),
    agenda: z.string().optional(),
  }),

  updateBoardMeeting: z.object({
    title: z.string().min(1).optional(),
    scheduledAt: z.string().optional(),
    location: z.string().optional(),
    mode: z.enum(["IN_PERSON", "VIRTUAL", "HYBRID"]).optional(),
    meetingLink: z.string().url().optional(),
    agenda: z.string().optional(),
  }),

  rsvpMeeting: z.object({
    rsvpStatus: z.enum(["ACCEPTED", "DECLINED", "EXCUSED"]),
    excuseReason: z.string().optional(),
  }),

  meetingCheckIn: z.object({
    lat: z.number().optional(),
    lng: z.number().optional(),
    accuracy: z.number().optional(),
    virtual: z.boolean().optional(),
  }),

  createMinutesDraft: z.object({
    boardMeetingId: z.number().int(),
    content: z.string().min(1),
  }),

  editMinutesDraft: z.object({
    content: z.string().min(1),
  }),

  submitMinutes: z.object({
    approverSteps: z
      .array(
        z.object({
          employeeId: z.number().int().optional(),
          boardMemberId: z.number().int().optional(),
        })
      )
      .min(1, "At least one approver is required"),
  }),

  createDecision: z.object({
    resolutionNumber: z.string().min(1),
    boardMeetingId: z.number().int().optional(),
    title: z.string().min(1),
    details: z.string().min(1),
    dateApproved: z.string(),
    budgetImplication: z.string().optional(),
  }),

  updateDecisionStatus: z.object({
    status: z.enum(["PENDING", "IN_PROGRESS", "COMPLETED", "OVERDUE"]),
  }),

  createAction: z.object({
    decisionId: z.number().int(),
    departmentId: z.number().int().optional(),
    responsibleEmployeeId: z.number().int().optional(),
    dueDate: z.string().optional(),
    budget: z.number().optional(),
    kpiId: z.number().int().optional(),
  }),

  updateActionProgress: z.object({
    progressPercent: z.number().min(0).max(100).optional(),
    status: z.enum(["PENDING", "IN_PROGRESS", "COMPLETED", "OVERDUE"]).optional(),
    evidenceUrl: z.string().optional(),
    evidenceType: z.string().optional(),
  }),

  openVote: z.object({
    decisionId: z.number().int(),
    votingType: z.enum(["OPEN", "SECRET", "ELECTRONIC"]),
  }),

  castBallot: z.object({
    choice: z.enum(["FOR", "AGAINST", "ABSTAIN"]),
  }),

  mfaConfirm: z.object({
    token: z.string().min(6).max(6),
  }),

  submitEvaluation: z.object({
    cycle: z.string().min(1),
    evaluationType: z.enum(["BOARD", "DIRECTOR_SELF", "COMMITTEE", "CHAIRMAN"]),
    targetBoardMemberId: z.number().int().optional(),
    committeeId: z.number().int().optional(),
    responses: z.record(z.any()),
    overallScore: z.number().optional(),
  }),

  createRole: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
  }),

  updateRole: z.object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
  }),

  setRolePermissions: z.object({
    permissionKeys: z.array(z.string()),
  }),

  assignRole: z.object({
    employeeId: z.number().int().optional(),
    boardMemberId: z.number().int().optional(),
  }),

  createNavItem: z.object({
    key: z.string().min(1),
    href: z.string().min(1),
    label: z.string().min(1),
    icon: z.string().min(1),
    section: z.enum(["main", "board"]).optional(),
    sortOrder: z.number().int().optional(),
    roles: z.array(z.string()).optional(),
    permissionKey: z.string().optional(),
    requiresEmployee: z.boolean().optional(),
    boardOversight: z.boolean().optional(),
    enabled: z.boolean().optional(),
  }),

  updateNavItem: z.object({
    href: z.string().min(1).optional(),
    label: z.string().min(1).optional(),
    icon: z.string().min(1).optional(),
    section: z.enum(["main", "board"]).optional(),
    sortOrder: z.number().int().optional(),
    roles: z.array(z.string()).optional(),
    permissionKey: z.string().optional(),
    requiresEmployee: z.boolean().optional(),
    boardOversight: z.boolean().optional(),
    enabled: z.boolean().optional(),
  }),

  createPermission: z.object({
    key: z.string().min(1),
    description: z.string().optional(),
  }),

  createPayslip: z.object({
    employeeId: z.number().int().positive(),
    month: z.string().min(1),
    paymentDate: z.string().min(1), // ISO or date string
    employeeName: z.string().optional(),
    employeeNumber: z.string().optional(),
    designation: z.string().optional(),
    department: z.string().optional(),
    location: z.string().optional(),
    baseSalary: z.number().nonnegative(),
    otherAllow: z.number().nonnegative().optional().default(0),
    consoSal: z.number().nonnegative().optional(),
    ssf5_5: z.number().nonnegative().optional(),
    taxableSal: z.number().nonnegative().optional(),
    taxDed: z.number().nonnegative().optional().default(0),
    grossSal: z.number().nonnegative().optional(),
    netSal: z.number().nonnegative().optional(),
    ssf13_0: z.number().nonnegative().optional(),
    ssf18_5: z.number().nonnegative().optional(),
    status: z.enum(["DRAFT", "ISSUED"]).optional().default("DRAFT"),
    notes: z.string().optional(),
  }),

  updatePayslip: z.object({
    month: z.string().min(1).optional(),
    paymentDate: z.string().min(1).optional(),
    employeeName: z.string().optional(),
    employeeNumber: z.string().optional(),
    designation: z.string().optional(),
    department: z.string().optional(),
    location: z.string().optional(),
    baseSalary: z.number().nonnegative().optional(),
    otherAllow: z.number().nonnegative().optional(),
    consoSal: z.number().nonnegative().optional(),
    ssf5_5: z.number().nonnegative().optional(),
    taxableSal: z.number().nonnegative().optional(),
    taxDed: z.number().nonnegative().optional(),
    grossSal: z.number().nonnegative().optional(),
    netSal: z.number().nonnegative().optional(),
    ssf13_0: z.number().nonnegative().optional(),
    ssf18_5: z.number().nonnegative().optional(),
    status: z.enum(["DRAFT", "ISSUED"]).optional(),
    notes: z.string().optional(),
  }),

  createPayrollRun: z.object({
    month: z.string().min(1, "Month is required"),
    year: z.number().int().positive("Valid year is required"),
    paymentDate: z.string().min(1, "Payment date is required"),
    notes: z.string().optional(),
  }),

  updatePayrollItem: z.object({
    baseSalary: z.number().nonnegative().optional(),
    transportAllowance: z.number().nonnegative().optional(),
    housingAllowance: z.number().nonnegative().optional(),
    otherAllowances: z.number().nonnegative().optional(),
    taxDed: z.number().nonnegative().optional(),
    useAutoTax: z.boolean().optional(),
  }),

  updateCompensation: z.object({
    baseSalary: z.number().nonnegative().optional(),
    transportAllowance: z.number().nonnegative().optional(),
    housingAllowance: z.number().nonnegative().optional(),
    otherAllowances: z.number().nonnegative().optional(),
    ssnitNumber: z.string().nullable().optional(),
    tinNumber: z.string().nullable().optional(),
    bankName: z.string().nullable().optional(),
    bankBranch: z.string().nullable().optional(),
    bankAccountNumber: z.string().nullable().optional(),
  }),
};

function validate(schemaName) {
  const schema = schemas[schemaName];
  if (!schema) throw new Error(`Unknown validation schema: ${schemaName}`);

  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(422).json({
        error: "Validation failed",
        details: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    req.body = result.data;
    next();
  };
}

module.exports = { validate };