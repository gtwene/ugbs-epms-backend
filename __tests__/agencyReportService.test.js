jest.mock("../services/reportService", () => ({
  getCompanyAnalytics: jest.fn(),
}));

const reportService = require("../services/reportService");
const {
  generateAgencyReport,
  getReportingRange,
  getPeriodLabel,
  selectSystemMetrics,
} = require("../services/agencyReportService");

const baseInput = {
  periodType: "quarterly",
  year: 2026,
  quarter: "Q1",
  agencyProfile: "Approved agency profile",
  achievements: "Programme A achieved its stated target.",
  reforms: "",
  challenges: "",
  recommendations: "",
};

const analytics = {
  headcount: { activeEmployees: 18, projectsActive: 2 },
  attendance: { total: 80, counts: { PRESENT: 72 }, avgAttendanceRate: 0.9 },
  tasks: { total: 12, counts: { VERIFIED: 8 }, avgTaskCompletionRate: 2 / 3 },
  leave: { total: 3, byType: { ANNUAL: 2 }, byStatus: { APPROVED: 2 } },
  kpi: { avgScore: 4.2, targetCount: 6 },
  departmentBreakdown: [{ name: "Operations", employeeCount: 8 }],
};

const generatedReport = {
  agencyProfile: "Approved agency profile",
  executiveSummary: "A factual summary.",
  introduction: "Agency introduction.",
  achievements: [{
    programmeProject: "Programme A",
    targets: "Target A",
    startDate: "2026-01-01",
    baseline: "Baseline A",
    implementationStatus: "Completed",
    outcomes: "Outcome A",
  }],
  reforms: [],
  challenges: [],
  recommendations: [],
};

describe("agency report period and metric helpers", () => {
  test("calculates quarter, half-year, and annual date ranges", () => {
    expect(getReportingRange({ periodType: "quarterly", year: 2026, quarter: "Q2" })).toEqual({
      from: new Date("2026-04-01T00:00:00.000Z"),
      to: new Date("2026-06-30T23:59:59.999Z"),
    });
    expect(getReportingRange({ periodType: "half-year", year: 2024, halfYear: "H2" })).toEqual({
      from: new Date("2024-07-01T00:00:00.000Z"),
      to: new Date("2024-12-31T23:59:59.999Z"),
    });
    expect(getReportingRange({ periodType: "annual", year: 2024 })).toEqual({
      from: new Date("2024-01-01T00:00:00.000Z"),
      to: new Date("2024-12-31T23:59:59.999Z"),
    });
    expect(getPeriodLabel({ periodType: "half-year", year: 2026, halfYear: "H1" }))
      .toBe("2026 H1 Half-Year Report");
  });

  test("selects aggregated system metrics without personal records", () => {
    const metrics = selectSystemMetrics(analytics);
    expect(metrics.activeEmployees).toBe(18);
    expect(metrics.attendance.attendanceRate).toBe(0.9);
    expect(metrics.kpi.scope).toContain("All-time");
    expect(JSON.stringify(metrics)).not.toContain("email");
  });
});

describe("generateAgencyReport", () => {
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;

  beforeEach(() => {
    reportService.getCompanyAnalytics.mockResolvedValue(analytics);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
    if (originalModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = originalModel;
  });

  test("returns a clear configuration error when no OpenAI key is set", async () => {
    delete process.env.OPENAI_API_KEY;
    await expect(generateAgencyReport(baseInput)).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringContaining("OPENAI_API_KEY"),
    });
    expect(reportService.getCompanyAnalytics).not.toHaveBeenCalled();
  });

  test("requests a structured report from OpenAI for the selected period", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    process.env.OPENAI_MODEL = "test-model";
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(generatedReport) } }] }),
    });

    const result = await generateAgencyReport(baseInput);
    const [url, options] = global.fetch.mock.calls[0];
    const requestBody = JSON.parse(options.body);

    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(requestBody.model).toBe("test-model");
    expect(requestBody.messages[1].content).toContain("2026-01-01");
    expect(result.reportingPeriod.label).toBe("2026 Q1 Quarterly Report");
    expect(result.report.achievements[0].programmeProject).toBe("Programme A");
    expect(result.systemMetrics.activeEmployees).toBe(18);
    expect(reportService.getCompanyAnalytics).toHaveBeenCalledWith({
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-03-31T23:59:59.999Z",
    });
  });

  test("rejects incomplete period selections before calling OpenAI", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const fetchMock = jest.spyOn(global, "fetch");
    await expect(generateAgencyReport({ periodType: "quarterly", year: 2026 }))
      .rejects.toMatchObject({ name: "ZodError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
