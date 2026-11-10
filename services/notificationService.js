const prisma = require("../config/prisma");
const { sendEmail } = require("../config/mailer");
const { sendSMS } = require("../config/smsGateway");

async function notify(employeeId, title, message, options = {}) {
  const notification = await prisma.notification.create({
    data: { employeeId: Number(employeeId), title, message },
  });

  // Best-effort delivery on top of the in-app record — a failed email/SMS
  // should never roll back or block the notification itself being recorded.
  deliverExternally(Number(employeeId), title, message, options).catch((err) => {
    console.error("Notification delivery failed:", err.message);
  });

  return notification;
}

// Same as notify(), but for a standalone board member (no Employee record) —
// e.g. an external director being told a meeting is scheduled.
async function notifyBoardMember(boardMemberId, title, message) {
  const notification = await prisma.notification.create({
    data: { boardMemberId: Number(boardMemberId), title, message },
  });

  deliverExternallyToBoardMember(Number(boardMemberId), title, message).catch((err) => {
    console.error("Board member notification delivery failed:", err.message);
  });

  return notification;
}

async function deliverExternally(employeeId, title, message, { email = true, sms = true } = {}) {
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) return;

  const tasks = [];

  if (email && employee.email) {
    tasks.push(sendEmail({ to: employee.email, subject: title, text: message }));
  }
  if (sms && employee.phone) {
    tasks.push(sendSMS({ to: employee.phone, message: `${title}: ${message}` }));
  }

  // Run both channels independently — one failing shouldn't block the other
  await Promise.allSettled(tasks);
}

async function deliverExternallyToBoardMember(boardMemberId, title, message) {
  const boardMember = await prisma.boardMember.findUnique({ where: { id: boardMemberId } });
  if (!boardMember) return;

  const tasks = [];
  if (boardMember.email) {
    tasks.push(sendEmail({ to: boardMember.email, subject: title, text: message }));
  }
  if (boardMember.phone) {
    tasks.push(sendSMS({ to: boardMember.phone, message: `${title}: ${message}` }));
  }

  await Promise.allSettled(tasks);
}

async function listForEmployee(employeeId, { unreadOnly } = {}) {
  return prisma.notification.findMany({
    where: {
      employeeId: Number(employeeId),
      read: unreadOnly === "true" ? false : undefined,
    },
    orderBy: { createdAt: "desc" },
  });
}

async function listForBoardMember(boardMemberId, { unreadOnly } = {}) {
  return prisma.notification.findMany({
    where: {
      boardMemberId: Number(boardMemberId),
      read: unreadOnly === "true" ? false : undefined,
    },
    orderBy: { createdAt: "desc" },
  });
}

async function markRead(notificationId) {
  return prisma.notification.update({
    where: { id: Number(notificationId) },
    data: { read: true },
  });
}

module.exports = { notify, notifyBoardMember, listForEmployee, listForBoardMember, markRead };