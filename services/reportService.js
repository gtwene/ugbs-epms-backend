const prisma = require("../config/prisma");

// item 11: turns a preset label into a concrete date range, so the frontend
// can just say "weekly"/"monthly"/"yearly" instead of computing dates
// itself. Falls back to an explicit from/to if both are given (lets a caller
// still request a custom range without a preset).
function resolvePeriodRange({ period, from, to } = {}) {
  if (from && to) return { from: new Date(from), to: new Date(to), period: period || "custom" };

  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const start = new Date(now);

  switch (period) {
    case "yearly":
      start.setMonth(0, 1);
      start.setHours(0, 0, 0, 0);
      return { from: start, to: end, period: "yearly" };
    case "monthly":
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      return { from: start, to: end, period: "monthly" };
    case "weekly":
    default: {
      // Monday-start week.
      const day = start.getDay();
      const diffToMonday = day === 0 ? 6 : day - 1;
      start.setDate(start.getDate() - diffToMonday);
      start.setHours(0, 0, 0, 0);
      return { from: start, to: end, period: period || "weekly" };
    }
  }
}

// Measures work hours from check-in and check-out timestamps.
// Deducts 1 hour lunch break for shifts > 5 hours (e.g. 8am to 5pm = 9h elapsed - 1h lunch = 8h worked),
// capped at 8 hours max per day per staff.
function calculateRecordWorkHours(record, now = new Date()) {
  if (!record) return 0;
  if (record.status !== "PRESENT" && record.status !== "LATE") return 0;
  if (!record.checkInTime) return 0;

  const checkIn = new Date(record.checkInTime);
  let checkOut = record.checkOutTime ? new Date(record.checkOutTime) : null;

  if (!checkOut) {
    const isToday = checkIn.toDateString() === now.toDateString();
    if (isToday) {
      checkOut = now > checkIn ? now : checkIn;
    } else {
      // Past day where check-out was omitted: default to close of business 17:00 (5:00 PM)
      checkOut = new Date(checkIn);
      checkOut.setHours(17, 0, 0, 0);
      if (checkOut <= checkIn) {
        checkOut = new Date(checkIn.getTime() + 8 * 3600 * 1000);
      }
    }
  }

  const diffMs = checkOut.getTime() - checkIn.getTime();
  if (diffMs <= 0) return 0;

  const rawHours = diffMs / (1000 * 60 * 60);
  const netHours = rawHours > 5 ? rawHours - 1 : rawHours;
  return Math.min(Math.max(netHours, 0), 8);
}

// Attendance summary for one employee over a date range — the base
// building block Modules 9-12 (weekly/monthly/quarterly/annual) all reuse.
async function getAttendanceSummary(employeeId, from, to) {
  const records = await prisma.attendance.findMany({
    where: {
      employeeId: Number(employeeId),
      date: { gte: new Date(from), lte: new Date(to) },
    },
  });

  const present = records.filter((r) => r.status === "PRESENT").length;
  const late = records.filter((r) => r.status === "LATE").length;
  const outsideGeofence = records.filter((r) => r.status === "OUTSIDE_GEOFENCE").length;
  const absent = records.filter((r) => r.status === "ABSENT").length;

  return {
    employeeId: Number(employeeId),
    from,
    to,
    totalDays: records.length,
    present,
    late,
    outsideGeofence,
    absent,
    attendanceRate: records.length > 0 ? present / records.length : null,
  };
}

async function getTaskCompletionSummary(employeeId, from, to) {
  const tasks = await prisma.task.findMany({
    where: {
      employeeId: Number(employeeId),
      createdAt: { gte: new Date(from), lte: new Date(to) },
    },
  });

  const verified = tasks.filter((t) => t.status === "VERIFIED").length;
  const rejected = tasks.filter((t) => t.status === "REJECTED").length;
  const pending = tasks.filter((t) => ["NOT_STARTED", "IN_PROGRESS", "SUBMITTED"].includes(t.status)).length;

  return {
    employeeId: Number(employeeId),
    from,
    to,
    totalTasks: tasks.length,
    verified,
    rejected,
    pending,
    completionRate: tasks.length > 0 ? verified / tasks.length : null,
  };
}

// Department-wide rollup — averages the per-employee attendance rate across the department
async function getDepartmentSummary(departmentId, from, to) {
  const employees = await prisma.employee.findMany({
    where: { departmentId: Number(departmentId), active: true },
  });

  const summaries = await Promise.all(
    employees.map((e) => getAttendanceSummary(e.id, from, to))
  );

  const rates = summaries.map((s) => s.attendanceRate).filter((r) => r !== null);
  const avgAttendanceRate = rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : null;

  return {
    departmentId: Number(departmentId),
    from,
    to,
    employeeCount: employees.length,
    avgAttendanceRate,
    employeeSummaries: summaries,
  };
}

// Company-wide rollup — same idea, across every active employee
async function getCompanySummary(from, to) {
  const employees = await prisma.employee.findMany({ where: { active: true } });

  const summaries = await Promise.all(
    employees.map((e) => getAttendanceSummary(e.id, from, to))
  );

  const rates = summaries.map((s) => s.attendanceRate).filter((r) => r !== null);
  const avgAttendanceRate = rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : null;

  return {
    from,
    to,
    employeeCount: employees.length,
    avgAttendanceRate,
  };
}

// Super Admin / CEO company-wide analytics dashboard — everything in one
// call: attendance & task rollups, leave breakdown, KPI average, headcount,
// a department comparison table, and 8-week trend lines for the two charts
// that most benefit from a trend view. Deliberately built with a handful of
// bulk queries (findMany + JS bucketing) rather than one query per employee
// per week — the existing getCompanySummary/getDepartmentSummary pattern is
// fine for smaller calls, but this endpoint does a lot more at once and
// N+1'ing all of it would get slow as headcount grows.
async function getCompanyAnalytics({ period, from, to } = {}) {
  const range = resolvePeriodRange({ period, from, to });

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const [
    employees,
    departments,
    attendanceInRange,
    attendanceToday,
    tasksInRange,
    leaveInRange,
    targets,
    boardMemberCounts,
    projectCounts,
  ] = await Promise.all([
    prisma.employee.findMany({
      where: { active: true },
      select: { id: true, departmentId: true },
    }),
    prisma.department.findMany({ select: { id: true, name: true } }),
    prisma.attendance.findMany({
      where: { date: { gte: range.from, lte: range.to } },
      select: { employeeId: true, status: true, date: true, checkInTime: true, checkOutTime: true },
    }),
    prisma.attendance.findMany({
      where: { date: { gte: startOfToday, lte: endOfToday } },
      select: { employeeId: true, status: true, date: true, checkInTime: true, checkOutTime: true },
    }),
    prisma.task.findMany({
      where: { createdAt: { gte: range.from, lte: range.to } },
      select: { employeeId: true, status: true, createdAt: true },
    }),
    prisma.leaveRequest.findMany({
      where: { createdAt: { gte: range.from, lte: range.to } },
      select: { type: true, approval: { select: { status: true } } },
    }),
    prisma.target.findMany({
      where: { score: { not: null } },
      select: { score: true, employeeId: true },
    }),
    prisma.boardMember.groupBy({ by: ["active"], _count: true }),
    prisma.project.groupBy({ by: ["status"], _count: true }),
  ]);

  const employeeDept = new Map(employees.map((e) => [e.id, e.departmentId]));

  // --- Company-wide attendance & task rollups ---
  const attendanceCounts = { PRESENT: 0, LATE: 0, OUTSIDE_GEOFENCE: 0, ABSENT: 0 };
  for (const a of attendanceInRange) attendanceCounts[a.status] = (attendanceCounts[a.status] || 0) + 1;
  const totalAttendance = attendanceInRange.length;
  const avgAttendanceRate = totalAttendance > 0 ? attendanceCounts.PRESENT / totalAttendance : null;

  // --- Work hours rollups based on sign-in & sign-out (8h/day, 40h/wk, 160h/mo, 1920h/yr) ---
  const staffCount = employees.length;
  let periodWorkHours = 0;
  for (const a of attendanceInRange) {
    periodWorkHours += calculateRecordWorkHours(a, now);
  }

  let todayWorkHours = 0;
  for (const a of attendanceToday) {
    todayWorkHours += calculateRecordWorkHours(a, now);
  }

  const todayTargetHours = staffCount * 8;
  const normalizedPeriod = (range.period || period || "monthly").toLowerCase();
  let periodTargetHours = staffCount * 160; // monthly default: 4 weeks x 40 hrs
  if (normalizedPeriod === "weekly") {
    periodTargetHours = staffCount * 40;
  } else if (normalizedPeriod === "yearly") {
    periodTargetHours = staffCount * 1920; // 12 months x 160 hrs
  }

  const todayProductivityRate = todayTargetHours > 0 ? Math.round((todayWorkHours / todayTargetHours) * 100) : 0;
  const periodProductivityRate = periodTargetHours > 0 ? Math.round((periodWorkHours / periodTargetHours) * 100) : 0;

  const taskCounts = { VERIFIED: 0, COMPLETED: 0, REJECTED: 0, PENDING: 0 };
  for (const t of tasksInRange) {
    if (["NOT_STARTED", "IN_PROGRESS", "SUBMITTED"].includes(t.status)) taskCounts.PENDING++;
    else taskCounts[t.status] = (taskCounts[t.status] || 0) + 1;
  }
  const totalTasks = tasksInRange.length;
  const doneTasks = taskCounts.VERIFIED + taskCounts.COMPLETED;
  const avgTaskCompletionRate = totalTasks > 0 ? doneTasks / totalTasks : null;

  // --- Leave breakdown ---
  const leaveByType = {};
  const leaveByStatus = { PENDING: 0, APPROVED: 0, REJECTED: 0, NONE: 0 };
  for (const l of leaveInRange) {
    leaveByType[l.type] = (leaveByType[l.type] || 0) + 1;
    const status = l.approval?.status || "NONE";
    leaveByStatus[status] = (leaveByStatus[status] || 0) + 1;
  }

  // --- KPI average (all-time — Target.period is a free-text label like
  // "2026-08", not comparable to a date range) ---
  const avgKpiScore = targets.length > 0 ? targets.reduce((sum, t) => sum + t.score, 0) / targets.length : null;

  // --- Department comparison ---
  const deptAttendance = new Map(); // deptId -> { present, total }
  for (const a of attendanceInRange) {
    const deptId = employeeDept.get(a.employeeId) ?? null;
    if (!deptAttendance.has(deptId)) deptAttendance.set(deptId, { present: 0, total: 0 });
    const bucket = deptAttendance.get(deptId);
    bucket.total++;
    if (a.status === "PRESENT") bucket.present++;
  }
  const deptTasks = new Map(); // deptId -> { done, total }
  for (const t of tasksInRange) {
    const deptId = employeeDept.get(t.employeeId) ?? null;
    if (!deptTasks.has(deptId)) deptTasks.set(deptId, { done: 0, total: 0 });
    const bucket = deptTasks.get(deptId);
    bucket.total++;
    if (["VERIFIED", "COMPLETED"].includes(t.status)) bucket.done++;
  }
  const deptEmployeeCounts = new Map();
  for (const e of employees) deptEmployeeCounts.set(e.departmentId ?? null, (deptEmployeeCounts.get(e.departmentId ?? null) || 0) + 1);

  const departmentBreakdown = departments.map((d) => {
    const att = deptAttendance.get(d.id);
    const tsk = deptTasks.get(d.id);
    return {
      departmentId: d.id,
      name: d.name,
      employeeCount: deptEmployeeCounts.get(d.id) || 0,
      attendanceRate: att && att.total > 0 ? att.present / att.total : null,
      taskCompletionRate: tsk && tsk.total > 0 ? tsk.done / tsk.total : null,
    };
  });

  // --- Headcount ---
  const activeCount = employees.length;
  const archivedCount = await prisma.employee.count({ where: { active: false } });
  const boardActive = boardMemberCounts.find((b) => b.active)?._count || 0;
  const boardArchived = boardMemberCounts.find((b) => !b.active)?._count || 0;
  const projectsActive = projectCounts.find((p) => p.status === "ACTIVE")?._count || 0;
  const projectsArchived = projectCounts.find((p) => p.status === "ARCHIVED")?._count || 0;

  // --- 8-week trend lines (attendance rate & task completion rate) ---
  const trendStart = new Date();
  trendStart.setDate(trendStart.getDate() - 7 * 8);
  trendStart.setHours(0, 0, 0, 0);

  const [trendAttendance, trendTasks] = await Promise.all([
    prisma.attendance.findMany({
      where: { date: { gte: trendStart } },
      select: { status: true, date: true },
    }),
    prisma.task.findMany({
      where: { createdAt: { gte: trendStart } },
      select: { status: true, createdAt: true },
    }),
  ]);

  function weekLabel(date) {
    const d = new Date(date);
    const day = d.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    d.setDate(d.getDate() - diffToMonday);
    return d.toISOString().slice(0, 10);
  }

  const attendanceByWeek = new Map();
  for (const a of trendAttendance) {
    const wk = weekLabel(a.date);
    if (!attendanceByWeek.has(wk)) attendanceByWeek.set(wk, { present: 0, total: 0 });
    const bucket = attendanceByWeek.get(wk);
    bucket.total++;
    if (a.status === "PRESENT") bucket.present++;
  }
  const attendanceTrend = [...attendanceByWeek.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([label, { present, total }]) => ({ label: label.slice(5), value: total > 0 ? present / total : 0 }));

  const tasksByWeek = new Map();
  for (const t of trendTasks) {
    const wk = weekLabel(t.createdAt);
    if (!tasksByWeek.has(wk)) tasksByWeek.set(wk, { done: 0, total: 0 });
    const bucket = tasksByWeek.get(wk);
    bucket.total++;
    if (["VERIFIED", "COMPLETED"].includes(t.status)) bucket.done++;
  }
  const taskTrend = [...tasksByWeek.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([label, { done, total }]) => ({ label: label.slice(5), value: total > 0 ? done / total : 0 }));

  return {
    period: period || "custom",
    from: range.from,
    to: range.to,
    attendance: {
      counts: attendanceCounts,
      total: totalAttendance,
      avgAttendanceRate,
      workHours: {
        staffCount,
        todayHours: Math.round(todayWorkHours),
        todayTargetHours,
        todayProductivityRate,
        periodHours: Math.round(periodWorkHours),
        periodTargetHours,
        periodProductivityRate,
        periodType: normalizedPeriod,
      },
    },
    tasks: { counts: taskCounts, total: totalTasks, avgTaskCompletionRate },
    leave: { byType: leaveByType, byStatus: leaveByStatus, total: leaveInRange.length },
    kpi: { avgScore: avgKpiScore, targetCount: targets.length },
    headcount: {
      activeEmployees: activeCount,
      archivedEmployees: archivedCount,
      boardMembersActive: boardActive,
      boardMembersArchived: boardArchived,
      projectsActive,
      projectsArchived,
    },
    departmentBreakdown,
    trends: { attendanceRateByWeek: attendanceTrend, taskCompletionRateByWeek: taskTrend },
  };
}

// --- Live rosters ---
// Distinct from the date-range summaries above: this is "what's happening
// right now, across everyone" rather than "how did things go over a
// period." Gated by its own permission (attendance.view.live /
// tasks.view.live) so Super Admin can hand this to CEO, HR, or anyone else
// without also granting the broader company-report permissions.

async function getLiveAttendance() {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const employees = await prisma.employee.findMany({
    where: { active: true },
    select: {
      id: true,
      staffId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      position: true,
      department: { select: { name: true } },
    },
    orderBy: { lastName: "asc" },
  });

  const todaysRecords = await prisma.attendance.findMany({
    where: { date: { gte: startOfToday, lte: endOfToday } },
    include: { officeLocation: true },
  });
  const recordByEmployee = new Map(todaysRecords.map((r) => [r.employeeId, r]));

  return employees.map((emp) => {
    const record = recordByEmployee.get(emp.id);
    return {
      employeeId: emp.id,
      staffId: emp.staffId || null,
      firstName: emp.firstName,
      lastName: emp.lastName,
      email: emp.email || null,
      phone: emp.phone || null,
      position: emp.position || null,
      department: emp.department?.name || null,
      status: record ? record.status : "NOT_CHECKED_IN",
      checkInTime: record?.checkInTime || null,
      checkOutTime: record?.checkOutTime || null,
      distanceMeters: record?.distanceMeters != null ? Math.round(record.distanceMeters) : null,
      checkInLat: record?.checkInLat ?? null,
      checkInLng: record?.checkInLng ?? null,
      checkInAccuracyM: record?.checkInAccuracyM != null ? Math.round(record.checkInAccuracyM) : null,
      checkOutLat: record?.checkOutLat ?? null,
      checkOutLng: record?.checkOutLng ?? null,
      checkInNote: record?.checkInNote || null,
      checkOutNote: record?.checkOutNote || null,
      officeLocation: record?.officeLocation
        ? {
            id: record.officeLocation.id,
            name: record.officeLocation.name,
            latitude: record.officeLocation.latitude,
            longitude: record.officeLocation.longitude,
            radiusMeters: record.officeLocation.radiusMeters,
          }
        : null,
    };
  });
}

async function getLiveTasks() {
  const employees = await prisma.employee.findMany({
    where: { active: true },
    select: { id: true, firstName: true, lastName: true, department: { select: { name: true } } },
    orderBy: { lastName: "asc" },
  });

  // Anything not COMPLETED/REJECTED is "currently live" — closed-out tasks
  // belong in the historical reports above, not this real-time view.
  const activeTasks = await prisma.task.findMany({
    where: { status: { notIn: ["COMPLETED", "REJECTED"] } },
    select: { id: true, employeeId: true, title: true, status: true, dueDate: true, progressPercent: true, createdAt: true },
    orderBy: { dueDate: "asc" },
  });
  const tasksByEmployee = new Map();
  for (const t of activeTasks) {
    if (!tasksByEmployee.has(t.employeeId)) tasksByEmployee.set(t.employeeId, []);
    tasksByEmployee.get(t.employeeId).push(t);
  }

  return employees.map((emp) => ({
    employeeId: emp.id,
    firstName: emp.firstName,
    lastName: emp.lastName,
    department: emp.department?.name || null,
    tasks: tasksByEmployee.get(emp.id) || [],
  }));
}

// item 11: the employee self-dashboard bundle — everything about the
// employee's own tasks, projects, approvals, and KPIs for a chosen period
// (weekly/monthly/yearly, or an explicit from/to), composed on top of data
// that already exists elsewhere. This is a read-only aggregation layer —
// nothing here creates new tables or duplicates a source of truth.
async function getMyFullReport({ employeeId, period, from, to }) {
  const range = resolvePeriodRange({ period, from, to });
  const fromIso = range.from.toISOString();
  const toIso = range.to.toISOString();

  const [attendance, tasks, targets, projectMemberships] = await Promise.all([
    getAttendanceSummary(employeeId, fromIso, toIso),
    getTaskCompletionSummary(employeeId, fromIso, toIso),
    prisma.target.findMany({
      where: { employeeId: Number(employeeId) },
      include: { kpi: true },
      orderBy: { period: "desc" },
    }),
    prisma.projectMember.findMany({
      where: { employeeId: Number(employeeId) },
      include: { project: { select: { id: true, name: true, status: true } } },
    }),
  ]);

  // Approval history relevant to *this* employee specifically: things they
  // submitted (as requester) and things they personally acted on.
  const myApprovals = await prisma.approval.findMany({
    where: {
      OR: [
        { leaveRequest: { employeeId: Number(employeeId) } },
        { task: { employeeId: Number(employeeId) } },
        { steps: { some: { approverId: Number(employeeId) } } },
      ],
    },
    include: {
      leaveRequest: { select: { type: true, startDate: true, endDate: true } },
      task: { select: { title: true } },
      steps: {
        include: { approver: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { stepOrder: "asc" },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });

  const kpiScoreAvg =
    targets.length > 0
      ? targets.filter((t) => t.score != null).reduce((sum, t) => sum + t.score, 0) /
        (targets.filter((t) => t.score != null).length || 1)
      : null;

  return {
    employeeId: Number(employeeId),
    period: period || "custom",
    from: range.from,
    to: range.to,
    attendance,
    tasks,
    kpis: { targets, averageScore: kpiScoreAvg },
    projects: projectMemberships.map((m) => ({ ...m.project, myRole: m.role })),
    approvals: myApprovals,
  };
}

module.exports = {
  getAttendanceSummary,
  getTaskCompletionSummary,
  getDepartmentSummary,
  getCompanySummary,
  getCompanyAnalytics,
  getLiveAttendance,
  getLiveTasks,
  getMyFullReport,
  resolvePeriodRange,
};