jest.mock("../config/prisma", () => ({
  scheduleItem: { findMany: jest.fn(), updateMany: jest.fn() },
  employee: { findMany: jest.fn() },
  systemSetting: { findUnique: jest.fn(), upsert: jest.fn() },
}));
jest.mock("../services/notificationService", () => ({ notify: jest.fn().mockResolvedValue({}) }));

const prisma = require("../config/prisma");
const { notify } = require("../services/notificationService");
const {
  sendDueReminders,
  getReminderSettings,
  updateReminderSettings,
} = require("../services/scheduleService");

describe("CEO schedule reminders (multi-interval)", () => {
  const now = new Date("2026-11-04T10:00:00Z");

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.systemSetting.findUnique.mockResolvedValue(null); // use default [1440, 720, 360, 60]
  });

  test("sends 24hr reminder when item is ~24h away and records sent interval", async () => {
    // 24 hours from now
    const scheduledAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const item = {
      id: 1,
      title: "Strategy Session",
      location: "HQ Boardroom",
      scheduledAt,
      sentReminders: JSON.stringify([]),
    };

    prisma.scheduleItem.findMany.mockResolvedValue([item]);
    prisma.employee.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.scheduleItem.updateMany.mockResolvedValue({ count: 1 });

    expect(await sendDueReminders(now)).toBe(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][1]).toContain("Strategy Session");
    expect(notify.mock.calls[0][2]).toContain("24 hours");

    // Verified updateMany was called to record interval 1440
    expect(prisma.scheduleItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sentReminders: JSON.stringify([1440]),
        }),
      })
    );
  });

  test("sends 1hr reminder when 24h was already sent", async () => {
    // 50 minutes from now (within 60m milestone)
    const scheduledAt = new Date(now.getTime() + 50 * 60 * 1000);
    const item = {
      id: 2,
      title: "Budget Review",
      location: "Office",
      scheduledAt,
      sentReminders: JSON.stringify([1440, 720, 360]), // previous milestones already sent
    };

    prisma.scheduleItem.findMany.mockResolvedValue([item]);
    prisma.employee.findMany.mockResolvedValue([{ id: 7 }]);
    prisma.scheduleItem.updateMany.mockResolvedValue({ count: 1 });

    expect(await sendDueReminders(now)).toBe(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][2]).toContain("in about 1 hour");

    expect(prisma.scheduleItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sentReminders: JSON.stringify([1440, 720, 360, 60]),
        }),
      })
    );
  });

  test("does not send if milestone was already sent", async () => {
    const scheduledAt = new Date(now.getTime() + 45 * 60 * 1000);
    const item = {
      id: 3,
      title: "Budget Review",
      scheduledAt,
      sentReminders: JSON.stringify([1440, 720, 360, 60]), // all eligible milestones sent
    };

    prisma.scheduleItem.findMany.mockResolvedValue([item]);
    prisma.employee.findMany.mockResolvedValue([{ id: 7 }]);

    expect(await sendDueReminders(now)).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });

  test("allows Super Admin to update and retrieve custom intervals", async () => {
    prisma.systemSetting.upsert.mockResolvedValue({});
    const updated = await updateReminderSettings({
      enabled: true,
      intervals: [1440, 720, 120, 30],
      sendEmail: true,
      sendSms: false,
    });

    expect(updated.intervals).toEqual([1440, 720, 120, 30]);
    expect(updated.sendSms).toBe(false);
    expect(prisma.systemSetting.upsert).toHaveBeenCalled();
  });
});
