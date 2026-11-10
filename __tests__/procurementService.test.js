jest.mock("../config/prisma", () => ({
  procurementRequest: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  procurementSupplier: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    upsert: jest.fn(),
  },
  supplierQuotation: { upsert: jest.fn() },
  rolePermission: { findMany: jest.fn() },
  employee: { findMany: jest.fn() },
}));

jest.mock("../services/notificationService", () => ({ notify: jest.fn() }));
jest.mock("../services/voucherService", () => ({ createVoucher: jest.fn() }));

const prisma = require("../config/prisma");
const voucherService = require("../services/voucherService");
const {
  createRequest,
  listRequests,
  getSuppliers,
  upsertQuotation,
  awardAndSubmit,
  createVoucherFromRequest,
  recordDelivery,
  completeRequest,
} = require("../services/procurementService");

describe("procurementService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.rolePermission.findMany.mockResolvedValue([]);
    prisma.employee.findMany.mockResolvedValue([]);
  });

  test("creates staff procurement requests with generated numbers and ordered line items", async () => {
    prisma.procurementRequest.findMany.mockResolvedValue([]);
    prisma.procurementRequest.create.mockImplementation(async ({ data }) => ({ id: 9, ...data }));

    const request = await createRequest({
      requestedById: 12,
      title: "Office stationery",
      justification: "Replenish supplies for daily operations.",
      lineItems: [{ category: "STATIONERY", description: "A4 paper", quantity: 5 }],
    });

    expect(request.requestNumber).toMatch(/^PR-\d{4}-0001$/);
    expect(request.lineItems.create).toEqual([
      { category: "STATIONERY", description: "A4 paper", quantity: 5, sortOrder: 0 },
    ]);
  });

  test("lists requests using only relations defined by the procurement schema", async () => {
    prisma.procurementRequest.findMany.mockResolvedValue([]);

    await listRequests({ employeeId: 12, permissions: ["procurement.manage"] });

    const query = prisma.procurementRequest.findMany.mock.calls[0][0];
    expect(query.include).toHaveProperty("requestedBy");
    expect(query.include).not.toHaveProperty("assignedProcurement");
  });

  test("derives supplier track record from completed delivery and inspection records", async () => {
    prisma.procurementSupplier.findMany.mockResolvedValue([{ id: 3, name: "Supplier" }]);
    prisma.procurementRequest.findMany.mockResolvedValue([
      {
        deliveryOnTime: true,
        inspectionPassed: true,
        inspectionQualityRating: 4,
        selectedQuotation: { supplierId: 3 },
      },
      {
        deliveryOnTime: false,
        inspectionPassed: false,
        inspectionQualityRating: 2,
        selectedQuotation: { supplierId: 3 },
      },
    ]);

    const suppliers = await getSuppliers();
    expect(suppliers[0].trackRecord).toEqual({
      completedOrders: 2,
      onTimeDeliveryPercent: 50,
      averageQualityRating: 3,
      inspectionPassPercent: 50,
    });
  });

  test("rejects invalid invoice validity and mobilization values", async () => {
    prisma.procurementRequest.findUnique.mockResolvedValue({ id: 1, status: "SOURCING" });
    prisma.procurementSupplier.findUnique.mockResolvedValue({ id: 2, active: true });
    const base = {
      procurementRequestId: 1,
      submittedById: 4,
      supplierId: 2,
      quotedPrice: 1000,
      qualityRating: 4,
      qualityNotes: "Good sample quality.",
      deliveryDays: 14,
      installationIncluded: false,
      invoiceNumber: "INV-1",
      invoiceDate: "2026-10-01",
      invoiceValidUntil: "2026-09-30",
      paymentTerm: "FULL_AFTER_EXECUTION",
    };

    await expect(upsertQuotation(base)).rejects.toThrow(/validity dates are invalid/);
    await expect(upsertQuotation({
      ...base,
      invoiceValidUntil: "2026-11-01",
      paymentTerm: "MOBILIZATION",
      mobilizationAmount: 1200,
    })).rejects.toThrow(/no more than the quoted price/);
    expect(prisma.supplierQuotation.upsert).not.toHaveBeenCalled();
  });

  test("only awards a valid quotation belonging to the request and notifies voucher creators", async () => {
    prisma.procurementRequest.findUnique
      .mockResolvedValueOnce({
        id: 1,
        status: "SOURCING",
        quotations: [{
          id: 10,
          supplierId: 2,
          invoiceValidUntil: new Date(Date.now() + 86400000),
        }],
      })
      .mockResolvedValueOnce({
        id: 1,
        requestNumber: "PR-2026-0001",
        selectedQuotation: { supplier: { name: "Supplier" }, quotedPrice: 250 },
      });
    prisma.procurementRequest.updateMany.mockResolvedValue({ count: 1 });

    await awardAndSubmit({ procurementRequestId: 1, quotationId: 10 });
    expect(prisma.procurementRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "SUBMITTED_TO_ACCOUNTANT", selectedQuotationId: 10 }),
    }));
    expect(prisma.rolePermission.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { permission: { key: "vouchers.create" } },
    }));
  });

  test("creates a linked Accountant voucher from the selected procurement quotation", async () => {
    const request = {
      id: 1,
      requestNumber: "PR-2026-0001",
      title: "Office chairs",
      status: "SUBMITTED_TO_ACCOUNTANT",
      selectedQuotation: {
        quotedPrice: 500,
        paymentTerm: "MOBILIZATION",
        mobilizationAmount: 100,
        invoiceNumber: "INV-22",
        invoiceValidUntil: new Date("2026-12-31T00:00:00.000Z"),
        supplier: { name: "Chair Supplier" },
      },
      voucher: null,
      lineItems: [],
    };
    prisma.procurementRequest.findUnique.mockResolvedValue(request);
    voucherService.createVoucher.mockResolvedValue({ id: 44, pvNumber: "PV-2026-0099" });
    prisma.procurementRequest.update.mockResolvedValue({});

    const voucher = await createVoucherFromRequest({
      procurementRequestId: 1,
      actingEmployeeId: 8,
      type: "TRANSFER",
    });

    expect(voucher.id).toBe(44);
    expect(voucherService.createVoucher).toHaveBeenCalledWith(expect.objectContaining({
      type: "TRANSFER",
      payee: "Chair Supplier",
      procurementRequestId: 1,
      lineItems: [{ description: "PR-2026-0001: Office chairs", amount: 500 }],
    }));
    expect(prisma.procurementRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "VOUCHER_RAISED" }),
    }));
  });

  test("requires a passed inspection and completed installation before closing procurement", async () => {
    prisma.procurementRequest.findUnique.mockResolvedValue({
      id: 1,
      status: "DELIVERY_RECORDED",
      inspectionPassed: true,
      installationCompleted: false,
      selectedQuotation: { installationIncluded: true },
    });

    await expect(completeRequest({ procurementRequestId: 1 })).rejects.toThrow(/installation/);
    expect(prisma.procurementRequest.update).not.toHaveBeenCalled();
  });

  test("records delivery timing and after-delivery inspection results", async () => {
    prisma.procurementRequest.findUnique.mockResolvedValue({
      id: 1,
      status: "VOUCHER_RAISED",
      createdAt: new Date("2026-10-01T00:00:00.000Z"),
      accountantSubmittedAt: new Date("2026-10-01T00:00:00.000Z"),
      selectedQuotation: { deliveryDays: 10, installationIncluded: false },
    });
    prisma.procurementRequest.update.mockResolvedValue({ status: "DELIVERY_RECORDED" });

    await recordDelivery({
      procurementRequestId: 1,
      deliveredAt: "2026-10-05",
      deliveryNotes: "Items delivered.",
      inspectionPassed: true,
      inspectionQualityRating: 5,
      inspectionNotes: "Quantity and condition verified.",
    });

    expect(prisma.procurementRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        deliveryOnTime: true,
        inspectionPassed: true,
        inspectionQualityRating: 5,
        status: "DELIVERY_RECORDED",
      }),
    }));
  });
});
