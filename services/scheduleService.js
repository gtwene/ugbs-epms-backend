const prisma = require("../config/prisma");

const INCLUDE = {
  createdBy: { select: { id: true, firstName: true, lastName: true } },
};

const SETTINGS_KEY = "CEO_SCHEDULE_REMINDER_SETTINGS";

const DEFAULT_SETTINGS = {
  enabled: true,
  // Ordered descending in minutes: 24h, 12h, 6h, 1h
  intervals: [1440, 720, 360, 60],
  sendEmail: true,
  sendSms: true,
};

async function getReminderSettings() {
  try {
    const record = await prisma.systemSetting.findUnique({
      where: { key: SETTINGS_KEY },
    });
    if (!record || !record.value) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(record.value);
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_SETTINGS.enabled,
      intervals: Array.isArray(parsed.intervals) && parsed.intervals.length > 0
        ? parsed.intervals.map(Number).filter((n) => !isNaN(n) && n > 0).sort((a, b) => b - a)
        : DEFAULT_SETTINGS.intervals,
      sendEmail: typeof parsed.sendEmail === "boolean" ? parsed.sendEmail : DEFAULT_SETTINGS.sendEmail,
      sendSms: typeof parsed.sendSms === "boolean" ? parsed.sendSms : DEFAULT_SETTINGS.sendSms,
    };
  } catch (err) {
    console.error("Failed to load reminder settings, falling back to default:", err.message);
    return { ...DEFAULT_SETTINGS };
  }
}

async function updateReminderSettings(data = {}) {
  const current = await getReminderSettings();
  const next = {
    enabled: typeof data.enabled === "boolean" ? data.enabled : current.enabled,
    intervals: Array.isArray(data.intervals)
      ? Array.from(new Set(data.intervals.map(Number).filter((n) => !isNaN(n) && n > 0))).sort((a, b) => b - a)
      : current.intervals,
    sendEmail: typeof data.sendEmail === "boolean" ? data.sendEmail : current.sendEmail,
    sendSms: typeof data.sendSms === "boolean" ? data.sendSms : current.sendSms,
  };

  if (!next.intervals.length) {
    throw new Error("At least one reminder interval must be configured");
  }

  await prisma.systemSetting.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  });

  return next;
}

async function createItem({ title, scheduledAt, location, notes, createdById, attachmentUrl, attachmentType }) {
  const item = await prisma.scheduleItem.create({
    data: {
      title,
      scheduledAt: new Date(scheduledAt),
      location,
      notes,
      createdById: Number(createdById),
      attachmentUrl,
      attachmentType,
      sentReminders: JSON.stringify([]),
    },
    include: INCLUDE,
  });

  try {
    const { notify } = require("./notificationService");
    const ceos = await prisma.employee.findMany({ where: { role: { name: "CEO" }, active: true } });
    const formattedDate = new Date(scheduledAt).toLocaleString();
    for (const ceo of ceos) {
      await notify(
        ceo.id,
        "📅 New CEO Schedule Item",
        `"${title}" scheduled for ${formattedDate} at ${location || "GTDC Head Office"}.`,
        { link: "schedule" }
      );
    }
  } catch (err) {
    console.warn("Failed to notify CEO of new schedule item:", err.message);
  }

  return item;
}

// No ownership restriction on who can edit/delete — this is a shared
// agenda for one person (the CEO), not a set of personal items each
// belonging to whoever created them, so anyone holding
// ceo-schedule.manage (Rachel or the CEO) can adjust any entry.
async function updateItem({ itemId, title, scheduledAt, location, notes, attachmentUrl, attachmentType }) {
  const existing = await prisma.scheduleItem.findUnique({ where: { id: Number(itemId) } });
  if (!existing) throw new Error("Schedule item not found");

  return prisma.scheduleItem.update({
    where: { id: existing.id },
    data: {
      title: title !== undefined ? title : undefined,
      scheduledAt: scheduledAt !== undefined ? new Date(scheduledAt) : undefined,
      // Rescheduled → the CEO should get fresh reminders for the new time.
      reminderSentAt: scheduledAt !== undefined ? null : undefined,
      sentReminders: scheduledAt !== undefined ? JSON.stringify([]) : undefined,
      location: location !== undefined ? location : undefined,
      notes: notes !== undefined ? notes : undefined,
      attachmentUrl: attachmentUrl !== undefined ? attachmentUrl : undefined,
      attachmentType: attachmentType !== undefined ? attachmentType : undefined,
    },
    include: INCLUDE,
  });
}

async function deleteItem(itemId) {
  const existing = await prisma.scheduleItem.findUnique({ where: { id: Number(itemId) } });
  if (!existing) throw new Error("Schedule item not found");
  await prisma.scheduleItem.delete({ where: { id: existing.id } });
  return { deleted: true };
}

async function list({ from, to } = {}) {
  return prisma.scheduleItem.findMany({
    where: from && to ? { scheduledAt: { gte: new Date(from), lte: new Date(to) } } : undefined,
    include: INCLUDE,
    orderBy: { scheduledAt: "asc" },
  });
}

function formatReminderTiming(targetInterval) {
  if (targetInterval >= 1440) {
    const days = Math.round(targetInterval / 1440);
    return days === 1 ? "in 24 hours (tomorrow)" : `in ${days} days`;
  }
  if (targetInterval >= 60) {
    const hours = Math.round(targetInterval / 60);
    return `in about ${hours} hour${hours === 1 ? "" : "s"}`;
  }
  return `in about ${targetInterval} minute${targetInterval === 1 ? "" : "s"}`;
}

// Multi-interval reminder evaluator: checks configured intervals (e.g. 24h, 12h, 6h, 1h)
// and sends SMS/email/in-app alert to every active CEO for upcoming meetings.
// Each interval milestone is claimed atomically and recorded in sentReminders so no interval
// fires twice.
async function sendDueReminders(now = new Date()) {
  const { notify } = require("./notificationService");
  const settings = await getReminderSettings();
  if (!settings.enabled || !settings.intervals?.length) return 0;

  const maxInterval = Math.max(...settings.intervals);
  const windowEnd = new Date(now.getTime() + maxInterval * 60 * 1000);

  const items = await prisma.scheduleItem.findMany({
    where: {
      scheduledAt: { gt: now, lte: windowEnd },
    },
    orderBy: { scheduledAt: "asc" },
  });

  if (!items.length) return 0;

  const ceos = await prisma.employee.findMany({ where: { role: { name: "CEO" }, active: true } });
  if (!ceos.length) return 0;

  let sentCount = 0;

  for (const item of items) {
    const diffMinutes = Math.max(1, Math.round((item.scheduledAt.getTime() - now.getTime()) / 60000));

    let sentList = [];
    try {
      sentList = item.sentReminders ? JSON.parse(item.sentReminders) : [];
      if (!Array.isArray(sentList)) sentList = [];
    } catch {
      sentList = [];
    }

    // Eligible milestone intervals where diffMinutes is at or within the interval
    // E.g. intervals = [1440, 720, 360, 60]. If diffMinutes = 300 (5h), eligible = [1440, 720, 360]
    const eligible = settings.intervals.filter((m) => diffMinutes <= m);
    if (!eligible.length) continue;

    // Filter to unsent intervals
    const unsent = eligible.filter((m) => !sentList.includes(m));
    if (!unsent.length) continue;

    // The active milestone to alert is the smallest unsent interval (closest to the actual remaining time)
    const targetInterval = Math.min(...unsent);

    // Atomically claim and record all eligible intervals >= targetInterval
    const nextSent = Array.from(new Set([...sentList, ...eligible.filter((m) => m >= targetInterval)]));

    const updated = await prisma.scheduleItem.updateMany({
      where: {
        id: item.id,
        OR: [
          { sentReminders: null },
          { sentReminders: item.sentReminders },
        ],
      },
      data: {
        sentReminders: JSON.stringify(nextSent),
        reminderSentAt: now,
      },
    });

    if (updated.count !== 1) continue; // Claimed concurrently

    const timeStr = item.scheduledAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const locationStr = item.location ? ` at ${item.location}` : "";
    const timingStr = formatReminderTiming(targetInterval);

    const title = `CEO Schedule Reminder: ${item.title}`;
    const message = `Reminder: "${item.title}" starts ${timingStr} (${timeStr})${locationStr}.`;

    await Promise.allSettled(
      ceos.map((ceo) =>
        notify(ceo.id, title, message, {
          email: settings.sendEmail,
          sms: settings.sendSms,
        })
      )
    );

    sentCount += 1;
  }

  return sentCount;
}

// Polls once a minute. Called from server.js (not app.js) so tests that
// import the app don't start a background timer.
function startReminderJob(intervalMs = 60 * 1000) {
  const run = () =>
    sendDueReminders().catch((err) => console.error("CEO schedule reminder job failed:", err.message));
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}

module.exports = {
  createItem,
  updateItem,
  deleteItem,
  list,
  getReminderSettings,
  updateReminderSettings,
  sendDueReminders,
  startReminderJob,
  DEFAULT_SETTINGS,
};
