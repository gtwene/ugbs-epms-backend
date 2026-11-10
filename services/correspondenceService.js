const prisma = require("../config/prisma");
const notificationService = require("./notificationService");
const taskService = require("./taskService");

const INCLUDE = {
  loggedBy: { select: { id: true, firstName: true, lastName: true } },
  assignedTo: { select: { id: true, firstName: true, lastName: true } },
  task: { select: { id: true, status: true } },
};

async function notifyCEOs(title, message) {
  const ceos = await prisma.employee.findMany({ where: { role: { name: "CEO" }, active: true } });
  await Promise.all(ceos.map((c) => notificationService.notify(c.id, title, message)));
}

async function log({ direction, channel, priority, subject, details, fromOrTo, loggedById, attachmentUrl, attachmentType }) {
  return prisma.correspondence.create({
    data: {
      direction,
      channel,
      priority: priority || "REGULAR",
      subject,
      details,
      fromOrTo,
      loggedById: Number(loggedById),
      attachmentUrl,
      attachmentType,
    },
    include: INCLUDE,
  });
}

// Same permission (correspondence.manage) as logging — whoever can log
// can also edit their own still-unsubmitted entries, mirroring how every
// other "edit while not yet acted on" flow in this app works.
async function update({ correspondenceId, actingEmployeeId, direction, channel, priority, subject, details, fromOrTo, attachmentUrl, attachmentType }) {
  const existing = await prisma.correspondence.findUnique({ where: { id: Number(correspondenceId) } });
  if (!existing) throw new Error("Correspondence not found");
  if (existing.loggedById !== Number(actingEmployeeId)) throw new Error("You can only edit correspondence you logged");
  if (existing.status !== "LOGGED") throw new Error("This has already been submitted and can no longer be edited");

  return prisma.correspondence.update({
    where: { id: existing.id },
    data: {
      direction: direction !== undefined ? direction : undefined,
      channel: channel !== undefined ? channel : undefined,
      priority: priority !== undefined ? priority : undefined,
      subject: subject !== undefined ? subject : undefined,
      details: details !== undefined ? details : undefined,
      fromOrTo: fromOrTo !== undefined ? fromOrTo : undefined,
      attachmentUrl: attachmentUrl !== undefined ? attachmentUrl : undefined,
      attachmentType: attachmentType !== undefined ? attachmentType : undefined,
    },
    include: INCLUDE,
  });
}

async function submit({ correspondenceId, actingEmployeeId }) {
  const existing = await prisma.correspondence.findUnique({ where: { id: Number(correspondenceId) }, include: INCLUDE });
  if (!existing) throw new Error("Correspondence not found");
  if (existing.loggedById !== Number(actingEmployeeId)) throw new Error("You can only submit correspondence you logged");
  if (existing.status !== "LOGGED") throw new Error("This has already been submitted");

  const updated = await prisma.correspondence.update({
    where: { id: existing.id },
    data: { status: "SUBMITTED" },
    include: INCLUDE,
  });

  await notifyCEOs(
    "New correspondence needs attention",
    `${updated.priority === "URGENT" ? "URGENT — " : ""}${updated.loggedBy.firstName} ${updated.loggedBy.lastName} submitted a ${updated.direction.toLowerCase()} ${updated.channel.toLowerCase()}: "${updated.subject}".`
  );

  return updated;
}

// The whole point of this feature — turns a submitted correspondence
// item into a real Task, assigned to whoever the CEO picks. Reuses
// taskService.createTask directly, so the responsible person gets the
// exact same start/submit/verify/complete lifecycle as any other task.
async function assign({ correspondenceId, actingEmployeeId, actingPermissions, targetEmployeeId, dueDate }) {
  const existing = await prisma.correspondence.findUnique({ where: { id: Number(correspondenceId) } });
  if (!existing) throw new Error("Correspondence not found");
  if (existing.status === "ASSIGNED") throw new Error("This has already been assigned");
  if (existing.status !== "SUBMITTED") throw new Error("This hasn't been submitted for attention yet");

  const task = await taskService.createTask({
    requesterId: actingEmployeeId,
    requesterPermissions: actingPermissions,
    targetEmployeeId,
    title: existing.subject,
    description: existing.details || undefined,
    dueDate,
  });

  const updated = await prisma.correspondence.update({
    where: { id: existing.id },
    data: { status: "ASSIGNED", assignedToId: Number(targetEmployeeId), taskId: task.id },
    include: INCLUDE,
  });

  return updated;
}

// One shared list — whoever can log correspondence (Exec Sec) or assign
// it (CEO) sees everything, regardless of status. Urgent items sort
// first.
async function list() {
  return prisma.correspondence.findMany({
    include: INCLUDE,
    orderBy: [{ priority: "asc" }, { createdAt: "desc" }], // URGENT is declared before REGULAR in the enum, so it sorts first
  });
}

module.exports = { log, update, submit, assign, list };