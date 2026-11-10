const staffMeetingService = require("../services/staffMeetingService");
const prisma = require("../config/prisma");
const dailyClient = require("../config/dailyClient");

jest.mock("../config/dailyClient", () => ({
  createRoom: jest.fn().mockResolvedValue({
    name: "mock-daily-room",
    url: "https://gtdc-test.daily.co/mock-daily-room",
  }),
  deleteRoom: jest.fn().mockResolvedValue(true),
}));

jest.mock("../services/notificationService", () => ({
  notify: jest.fn().mockResolvedValue(true),
}));

describe("StaffMeetingService", () => {
  describe("canUserOrganize", () => {
    it("allows SUPER_ADMIN", async () => {
      const allowed = await staffMeetingService.canUserOrganize({ role: "SUPER_ADMIN" });
      expect(allowed).toBe(true);
    });

    it("allows PA role", async () => {
      const allowed = await staffMeetingService.canUserOrganize({ role: "PA" });
      expect(allowed).toBe(true);
    });

    it("allows CEO, DEPUTY_CEO, and HR", async () => {
      expect(await staffMeetingService.canUserOrganize({ role: "CEO" })).toBe(true);
      expect(await staffMeetingService.canUserOrganize({ role: "DEPUTY_CEO" })).toBe(true);
      expect(await staffMeetingService.canUserOrganize({ role: "HR" })).toBe(true);
    });

    it("allows user with canOrganizeMeetings flag", async () => {
      const allowed = await staffMeetingService.canUserOrganize({
        role: "EMPLOYEE",
        canOrganizeMeetings: true,
      });
      expect(allowed).toBe(true);
    });

    it("allows user with staff.meetings.manage permission", async () => {
      const allowed = await staffMeetingService.canUserOrganize({
        role: "SUPERVISOR",
        permissions: ["staff.meetings.manage"],
      });
      expect(allowed).toBe(true);
    });

    it("denies regular EMPLOYEE without mandate", async () => {
      const allowed = await staffMeetingService.canUserOrganize({
        role: "EMPLOYEE",
        permissions: ["nav.staffmeetings.view"],
      });
      expect(allowed).toBe(false);
    });
  });
});
