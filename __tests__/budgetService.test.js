jest.mock("../config/prisma", () => ({
  employee: { findUnique: jest.fn() },
  sharedDocument: { findMany: jest.fn() },
  voucher: { findMany: jest.fn() },
  moneyRequest: { findMany: jest.fn() },
  payslip: { findMany: jest.fn() },
}));

const JSZip = require("jszip");
const prisma = require("../config/prisma");
const {
  generateAnnualBudget,
  aggregateVoucherLines,
  aggregatePendingMoneyRequests,
  aggregatePayroll,
  buildBudgetForecast,
  redactIdentifiers,
  extractDocxText,
  extractDocumentText,
  prepareBudgetSources,
  extractExplicitMoneyAmounts,
  normalizeDocumentEvidence,
  validateAiBudgetLines,
} = require("../services/budgetService");

describe("budget source aggregation", () => {
  test("aggregates voucher costs and keeps credits separate without stripping financial amounts", () => {
    const result = aggregateVoucherLines([
      {
        entryType: "DEBIT",
        lineItems: [
          { description: "Office supplies UGBS-123", amount: 100.105 },
          { description: "office supplies", amount: 50 },
        ],
      },
      { entryType: "CREDIT", lineItems: [{ description: "Refund", amount: 25 }] },
    ]);

    expect(result.debitTotal).toBeCloseTo(150.105);
    expect(result.creditTotal).toBe(25);
    expect(result.debitCount).toBe(2);
    expect(result.expenseLines).toHaveLength(2);
    expect(result.expenseLines[0].description).toContain("[staff identifier redacted]");
  });

  test("aggregates only pending requests and excludes actioned and declined records", () => {
    const result = aggregatePendingMoneyRequests([
      { status: "PENDING", lineItems: [{ description: "Fuel", amount: 250 }] },
      { status: "PENDING", lineItems: [{ description: "Fuel", amount: 150 }] },
      { status: "ACTIONED", lineItems: [{ description: "Fuel", amount: 500 }] },
      { status: "DECLINED", lineItems: [{ description: "Repairs", amount: 200 }] },
    ]);

    expect(result).toEqual({
      requestCount: 2,
      lineCount: 2,
      requestedTotal: 400,
      expenseLines: [{ description: "Fuel", amount: 400, lineCount: 2 }],
    });
  });

  test("aggregates payslips by department and month without employee identifiers", () => {
    const result = aggregatePayroll([
      { department: "Operations", paymentDate: "2026-01-25", grossSal: 1000, ssf13_0: 130, employeeId: 7 },
      { department: "Operations", paymentDate: "2026-01-25", grossSal: 1200, ssf13_0: 156, employeeId: 8 },
    ]);

    expect(result.departments).toEqual([{
      department: "Operations",
      issuedSlipCount: 2,
      monthsCovered: ["2026-01"],
      grossPay: 2200,
      employerPension: 286,
      totalEmployerCost: 2486,
    }]);
    expect(JSON.stringify(result)).not.toContain("employeeId");
  });

  test("applies adjustments and reports unassigned voucher spending", () => {
    const result = buildBudgetForecast({
      voucherSummary: { debitTotal: 1200 },
      payrollSummary: {
        monthsCovered: ["2025-01", "2025-02"],
        departments: [{
          department: "Operations",
          totalEmployerCost: 1000,
          monthsCovered: ["2025-01", "2025-02"],
        }],
      },
      elapsedMonths: 12,
      assumptions: { nonPayrollAdjustmentPercent: 10, payrollAdjustmentPercent: 0 },
    });

    expect(result.nonPayrollCompanyWide.proposedBudget).toBe(1320);
    expect(result.nonPayrollCompanyWide.label).toBe("Company-wide / unassigned");
    expect(result.payrollByDepartment[0].proposedBudget).toBe(6000);
    expect(result.totalProposedBudget).toBe(7320);
  });

  test("uses overall payroll coverage to avoid overannualizing departments with sparse records", () => {
    const result = buildBudgetForecast({
      voucherSummary: { debitTotal: 0 },
      payrollSummary: {
        monthsCovered: ["2026-01", "2026-02"],
        departments: [
          { department: "Operations", totalEmployerCost: 100, monthsCovered: ["2026-01"] },
          { department: "Finance", totalEmployerCost: 300, monthsCovered: ["2026-02"] },
        ],
      },
      elapsedMonths: 2,
      assumptions: { nonPayrollAdjustmentPercent: 0, payrollAdjustmentPercent: 0 },
    });

    expect(result.payrollByDepartment).toEqual([
      {
        department: "Operations",
        baselineActual: 100,
        monthsCovered: 1,
        annualizationMonths: 2,
        annualizedBaseline: 600,
        adjustmentPercent: 0,
        proposedBudget: 600,
      },
      {
        department: "Finance",
        baselineActual: 300,
        monthsCovered: 1,
        annualizationMonths: 2,
        annualizedBaseline: 1800,
        adjustmentPercent: 0,
        proposedBudget: 1800,
      },
    ]);
    expect(result.totalProposedBudget).toBe(2400);
  });

  test("redacts contact and staff identifiers while preserving currency values and years", () => {
    expect(redactIdentifiers("GHS 1200 in 2026; UGBS-009; 0241234567; person@example.com"))
      .toBe("GHS 1200 in 2026; [staff identifier redacted]; [phone redacted]; [email redacted]");
  });

  test("extracts DOCX text while preserving paragraphs, tabs, and escaped symbols", () => {
    expect(extractDocxText(
      "<w:document><w:p><w:r><w:t>GHS 120 &amp; costs &lt; forecast</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:document>"
    )).toBe("GHS 120 & costs < forecast\nSecond paragraph");
  });

  test("prepares voucher limits from the highest complete annual history, not a combined multi-year total", () => {
    const vouchers = aggregateVoucherLines([
      { entryType: "DEBIT", date: "2024-01-10", lineItems: [{ description: "Internet", amount: 80 }] },
      { entryType: "DEBIT", date: "2025-01-10", lineItems: [{ description: "Internet", amount: 100 }] },
      { entryType: "DEBIT", date: "2025-08-10", lineItems: [{ description: "Internet", amount: 200 }] },
    ]);
    const sources = prepareBudgetSources(vouchers, { expenseLines: [] }, { content: [] });

    expect(sources.historicalVoucherLines[0]).toMatchObject({
      sourceKey: "V1",
      budgetLimit: 300,
      valuesByYear: { 2024: 80, 2025: 300 },
      monthsByYear: { 2024: ["2024-01"], 2025: ["2025-01", "2025-08"] },
    });
  });

  test("validates AI budget lines against evidence caps and prevents duplicate source allocation", () => {
    const sources = new Map([
      ["V1", {
        sourceKey: "V1",
        kind: "voucher",
        budgetLimit: 100,
        valuesByYear: { 2025: 100 },
        monthsByYear: { 2025: ["2025-01", "2025-02", "2025-03"] },
      }],
      ["M1", { sourceKey: "M1", kind: "pending_request", budgetLimit: 40 }],
    ]);
    const validLine = {
      category: "Recurring internet",
      budgetType: "recurring",
      proposedAmount: 90,
      rationale: "Repeated cost supported by approved vouchers.",
      sourceReferences: ["V1"],
      documentEvidence: [],
    };
    const adjustments = { nonPayrollAdjustmentPercent: 0, payrollAdjustmentPercent: 10 };
    expect(validateAiBudgetLines([validLine], sources, adjustments)[0].proposedBudget).toBe(90);
    expect(() => validateAiBudgetLines([{ ...validLine, proposedAmount: 101 }], sources, adjustments))
      .toThrow(/above the cited source evidence/);
    expect(() => validateAiBudgetLines([validLine, { ...validLine, category: "Other" }], sources, adjustments))
      .toThrow(/multiple budget lines/);
    const duplicateDescriptions = new Map([
      ["V1", { sourceKey: "V1", kind: "voucher", description: "Fuel", budgetLimit: 100 }],
      ["M1", { sourceKey: "M1", kind: "pending_request", description: " fuel ", budgetLimit: 40 }],
    ]);
    expect(() => validateAiBudgetLines([{
      ...validLine,
      category: "Fuel",
      budgetType: "provisional",
      proposedAmount: 100,
      sourceReferences: ["V1", "M1"],
    }], duplicateDescriptions, adjustments)).toThrow(/double-counted matching/);
    expect(validateAiBudgetLines([{
      ...validLine,
      category: "Pending need",
      budgetType: "one-time",
      proposedAmount: 40,
      sourceReferences: ["M1"],
    }], sources, adjustments)[0].budgetType).toBe("provisional");
  });

  test("requires an exact quoted document amount before using that document as financial evidence", () => {
    const sources = prepareBudgetSources(
      { expenseLines: [] },
      { expenseLines: [] },
      { content: [{ sourceKey: "D1", text: "The annual service plan is GHS 1,200." }] }
    ).sources;
    expect(extractExplicitMoneyAmounts("The annual service plan is GHS 1,200.")).toEqual([1200]);
    const line = {
      category: "Annual service",
      budgetType: "one-time",
      proposedAmount: 1200,
      rationale: "The document specifies the service cost.",
      sourceReferences: ["D1"],
      documentEvidence: [{ sourceKey: "D1", evidenceQuote: "The annual service plan is GHS 1,200." }],
    };

    const adjustments = { nonPayrollAdjustmentPercent: 0, payrollAdjustmentPercent: 0 };
    expect(validateAiBudgetLines([line], sources, adjustments)[0].proposedBudget).toBe(1200);
    const wrappedSources = new Map([
      ["D1", { ...sources.get("D1"), text: "The annual service\nplan is GHS 1,200." }],
    ]);
    expect(normalizeDocumentEvidence(wrappedSources.get("D1").text))
      .toContain(normalizeDocumentEvidence(line.documentEvidence[0].evidenceQuote));
    expect(validateAiBudgetLines([line], wrappedSources, adjustments)[0].proposedBudget).toBe(1200);
    expect(() => validateAiBudgetLines([{
      ...line,
      documentEvidence: [{ sourceKey: "D1", evidenceQuote: "The annual service plan." }],
    }], sources, adjustments)).toThrow(/document/);
  });
});

describe("generateAnnualBudget", () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousModel = process.env.OPENAI_MODEL;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.employee.findUnique.mockResolvedValue({ departmentId: 4 });
    prisma.sharedDocument.findMany.mockResolvedValue([]);
    prisma.voucher.findMany.mockResolvedValue([{
      entryType: "DEBIT",
      lineItems: [
        { description: "Office supplies", amount: 100 },
        { description: "Travel costs", amount: 50 },
      ],
    }]);
    prisma.moneyRequest.findMany.mockResolvedValue([]);
    prisma.payslip.findMany.mockResolvedValue([
      { department: "Operations", paymentDate: `${new Date().getFullYear()}-01-25`, grossSal: 1000, ssf13_0: 130 },
      { department: "Operations", paymentDate: `${new Date().getFullYear()}-01-25`, grossSal: 1200, ssf13_0: 156 },
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = previousModel;
  });

  test("does not load financial or document sources without the OpenAI key", async () => {
    delete process.env.OPENAI_API_KEY;
    await expect(generateAnnualBudget({
      user: { id: 1, role: "ACCOUNTANT" },
      year: new Date().getFullYear() + 1,
      nonPayrollAdjustmentPercent: 0,
      payrollAdjustmentPercent: 0,
    })).rejects.toMatchObject({ statusCode: 503 });
    expect(prisma.voucher.findMany).not.toHaveBeenCalled();
    expect(prisma.sharedDocument.findMany).not.toHaveBeenCalled();
  });

  test("asks AI to construct evidence-bounded budget lines and calculates the total from those lines", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    prisma.moneyRequest.findMany.mockResolvedValue([
      {
        status: "PENDING",
        lineItems: [{ description: "Fuel and local travel", amount: 400 }],
      },
    ]);
    const fetchMock = jest.spyOn(global, "fetch").mockImplementation(async (_url, options) => {
      const request = JSON.parse(options.body);
      const prompt = JSON.parse(request.messages[1].content);
      expect(prompt.departmentPayrollEvidence).toEqual([{
        sourceKey: "P1",
        kind: "payroll",
        department: "Operations",
        baselineActual: 2486,
        monthsCovered: 1,
        annualizationMonths: 1,
        budgetLimit: 29832,
      }]);
      expect(prompt.payrollPrivacy).toContain("No employee names");
      expect(JSON.stringify(prompt.departmentPayrollEvidence)).not.toContain("employeeId");
      expect(prompt.currentPendingRequestNeeds).toEqual([{
        sourceKey: "M1",
        kind: "pending_request",
        description: "Fuel and local travel",
        requestedAmount: 400,
        budgetLimit: 400,
        lineCount: 1,
      }]);
      expect(prompt.moneyRequestSourceTotals).toEqual({
        pendingRequestCount: 1,
        pendingRequestLineCount: 1,
        pendingRequestedAmount: 400,
      });
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify({
                budgetLines: [
                  {
                    category: "Operations payroll",
                    budgetType: "recurring",
                    proposedAmount: 29832,
                    rationale: "Annualized from available department-level issued payroll.",
                    sourceReferences: ["P1"],
                    documentEvidence: [],
                  },
                  {
                    category: "Office supplies",
                    budgetType: "one-time",
                    proposedAmount: 100,
                    rationale: "Supported by the approved voucher history.",
                    sourceReferences: ["V1"],
                    documentEvidence: [],
                  },
                  {
                    category: "Travel costs",
                    budgetType: "one-time",
                    proposedAmount: 50,
                    rationale: "Supported by the approved voucher history.",
                    sourceReferences: ["V2"],
                    documentEvidence: [],
                  },
                  {
                    category: "Fuel and local travel",
                    budgetType: "one-time",
                    proposedAmount: 400,
                    rationale: "A current request identifies this planning need.",
                    sourceReferences: ["M1"],
                    documentEvidence: [],
                  },
                ],
                summary: "Budget based on recorded history.",
                recommendations: ["Review the central cost-centre allocation."],
              }),
            },
          }],
        }),
      };
    });

    const result = await generateAnnualBudget({
      user: { id: 1, role: "ACCOUNTANT" },
      year: new Date().getFullYear() + 1,
      nonPayrollAdjustmentPercent: 10,
      payrollAdjustmentPercent: 5,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.budget.companyWideExpensesByCategory).toHaveLength(3);
    expect(result.budget.companyWideExpensesByCategory[0].costCentre).toBe("Company-wide / unassigned");
    expect(result.budget.companyWideExpenses.proposedBudget).toBe(605);
    expect(result.budget.totalProposedBudget).toBeCloseTo(31928.6);
    expect(result.sourceCoverage.pendingMoneyRequests).toBe(1);
    expect(result.budget.payrollByDepartment[0].proposedBudget).toBeCloseTo(31323.6);
    expect(prisma.voucher.findMany.mock.calls[0][0].where.status).toBe("APPROVED");
    expect(prisma.voucher.findMany.mock.calls[0][0].where.date.gte.getFullYear())
      .toBe(new Date().getFullYear() - 2);
    expect(prisma.moneyRequest.findMany.mock.calls[0][0].where).toEqual({ status: "PENDING" });
    expect(prisma.moneyRequest.findMany.mock.calls[0][0].select).toEqual({
      status: true,
      lineItems: { select: { description: true, amount: true } },
    });
    expect(prisma.payslip.findMany.mock.calls[0][0].where.status).toBe("ISSUED");
    expect(prisma.payslip.findMany.mock.calls[0][0].select).toEqual({
      department: true,
      paymentDate: true,
      grossSal: true,
      ssf13_0: true,
    });
  });

  test("queries only shared non-private, unencrypted documents accessible to the employee", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    prisma.sharedDocument.findMany.mockResolvedValue([
      {
        isPrivate: true,
        isEncrypted: false,
        fileUrl: "https://res.cloudinary.com/example/private.txt",
        fileName: "private.txt",
      },
      {
        isPrivate: false,
        isEncrypted: true,
        fileUrl: "https://res.cloudinary.com/example/encrypted.txt",
        fileName: "encrypted.txt",
      },
    ]);
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              budgetLines: [{
                category: "Operations payroll",
                budgetType: "recurring",
                proposedAmount: 29832,
                rationale: "Annualized from aggregate payroll.",
                sourceReferences: ["P1"],
                documentEvidence: [],
              }],
              summary: "No shared documents were eligible.",
              recommendations: [],
            }),
          },
        }],
      }),
    });

    const result = await generateAnnualBudget({
      user: { id: 1, role: "ACCOUNTANT" },
      year: new Date().getFullYear() + 1,
      nonPayrollAdjustmentPercent: 0,
      payrollAdjustmentPercent: 0,
    });

    expect(prisma.sharedDocument.findMany.mock.calls[0][0].where).toEqual({
      isPrivate: false,
      isEncrypted: false,
      OR: [
        { senderId: 1 },
        { recipients: { some: { recipientId: 1 } } },
        { isAllStaff: true },
        { departmentId: 4 },
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.openai.com/v1/chat/completions");
    expect(result.sourceCoverage.sharedDocumentsAccessible).toBe(0);
  });

  test("extracts XLSX sheets and cell values from shared documents", async () => {
    const archive = new JSZip();
    archive.file(
      "[Content_Types].xml",
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      "</Types>"
    );
    archive.file(
      "_rels/.rels",
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      "</Relationships>"
    );
    archive.file(
      "xl/workbook.xml",
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>'
    );
    archive.file(
      "xl/_rels/workbook.xml.rels",
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      "</Relationships>"
    );
    archive.file(
      "xl/worksheets/sheet1.xml",
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Category</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c></row>' +
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Supplies</t></is></c><c r="B2"><v>1200</v></c></row>' +
      "</sheetData></worksheet>"
    );
    const workbook = await archive.generateAsync({ type: "nodebuffer" });
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      arrayBuffer: async () => workbook.buffer.slice(
        workbook.byteOffset,
        workbook.byteOffset + workbook.byteLength
      ),
    });

    const extracted = await extractDocumentText({
      fileName: "budget.xlsx",
      fileType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      fileUrl: "https://res.cloudinary.com/example/raw/upload/budget.xlsx",
      fileSize: workbook.length,
    });

    expect(extracted).toContain("Sheet: Budget");
    expect(extracted).toContain("Category\tAmount");
    expect(extracted).toContain("Supplies\t1200");
  });

  test("rejects a budget outside the current or next year", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    await expect(generateAnnualBudget({
      user: { id: 1, role: "ACCOUNTANT" },
      year: new Date().getFullYear() + 2,
      nonPayrollAdjustmentPercent: 0,
      payrollAdjustmentPercent: 0,
    })).rejects.toMatchObject({ statusCode: 422 });
    expect(prisma.voucher.findMany).not.toHaveBeenCalled();
  });
});
