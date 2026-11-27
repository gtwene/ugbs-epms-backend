const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

// Default password for every seeded account — change these before using
// anything beyond local development.
const SEED_PASSWORD = "Password123!";

// --- Permission catalog ---
// Route enforcement now genuinely checks these (requirePermission /
// requireRoleOrPermission in middleware/auth.js), not just requireRole().
// board.manage and board.members.manage are deliberately SEPARATE keys —
// they used to be conflated under one "board.manage" key, which caused a
// real problem: granting CEO/Deputy CEO their existing committee/meeting
// access would have also silently re-opened board member onboarding
// (which was deliberately locked to Super Admin only). Splitting them
// means each is independently delegable.
const PERMISSIONS = [
  { key: "employees.manage", description: "Create, edit, and deactivate employee accounts" },
  { key: "employees.view", description: "View the employee directory" },
  { key: "attendance.manage", description: "Configure office locations and geofences" },
  { key: "org.config.manage", description: "Create departments and office locations" },
  { key: "tasks.approve", description: "Approve or reject submitted tasks" },
  { key: "tasks.assign.any", description: "Assign tasks to any employee, not just your own direct reports" },
  { key: "leave.approve", description: "Approve or reject leave requests" },
  { key: "kpi.manage", description: "Define KPIs and set/record targets" },
  { key: "kpi.view", description: "View KPI targets and scores" },
  { key: "reports.view.department", description: "View department-wide reports" },
  { key: "reports.view.company", description: "View company-wide reports" },
  { key: "budget.generate", description: "Generate company-wide annual operating-budget drafts from finance data and accessible shared documents" },
  { key: "attendance.view.live", description: "View live attendance status for every employee, right now" },
  { key: "tasks.view.live", description: "View live task status for every employee, right now" },
  { key: "approvals.history.view.all", description: "View company-wide approval history (not just your own)" },
  { key: "board.members.manage", description: "Create, edit, and deactivate board member accounts" },
  { key: "board.manage", description: "Manage board committees, meetings, and minutes" },
  { key: "board.decisions.manage", description: "Create/manage board decisions, action tracking, and voting" },
  { key: "board.view", description: "View board information" },
  { key: "admin.roles.manage", description: "Create and configure roles and permissions" },
  { key: "payslips.manage", description: "Create, edit, issue, and manage all employee payslips" },
  { key: "correspondence.manage", description: "Manage official correspondence" },
  { key: "visitors.manage", description: "Register and manage visitors" },
  { key: "visitors.view", description: "View the visitor log" },
  { key: "ceo-schedule.manage", description: "View and manage the CEO's shared schedule" },
  { key: "vouchers.create", description: "Create, edit, and submit payment vouchers" },
  { key: "vouchers.view.all", description: "View all payment vouchers" },
  { key: "payslips.create", description: "Fill and create staff payslips" },
  { key: "payslips.view.all", description: "View all staff payslips across the organization" },
  { key: "staff.meetings.manage", description: "Create, schedule, edit, and cancel staff video meetings" },
  { key: "staff.meetings.view", description: "View staff meetings and join Daily.co video calls" },
  { key: "feedback.submit", description: "Submit classroom, facility, and student feedback with photo evidence" },
  { key: "feedback.manage", description: "Review feedback reports, record action decisions, and configure School Administrators" },

  // --- Sidebar visibility ---
  // These control whether a nav item shows up at all — separate from
  // permissions that gate the underlying data. Before these existed, ~9
  // items (Dashboard, Attendance, Tasks, Leave, KPIs, My Team, Approvals,
  // Reports, Notifications, My Actions) were unconditionally visible to
  // every employee with no way for Super Admin to hide them for anyone.
  // Granted to every staff role by default below, so nothing changes for
  // existing users until Super Admin deliberately unchecks one.
  { key: "nav.dashboard.view", description: "Show the Dashboard link in the sidebar" },
  { key: "nav.attendance.view", description: "Show the Attendance link in the sidebar" },
  { key: "nav.tasks.view", description: "Show the Tasks link in the sidebar" },
  { key: "nav.leave.view", description: "Show the Leave link in the sidebar" },
  { key: "nav.kpis.view", description: "Show the KPIs & Targets link in the sidebar" },
  { key: "nav.myteam.view", description: "Show the My Team link in the sidebar" },
  { key: "nav.approvals.view", description: "Show the Approvals link in the sidebar" },
  { key: "nav.reports.view", description: "Show the Reports link in the sidebar" },
  { key: "nav.notifications.view", description: "Show the Notifications link in the sidebar" },
  { key: "nav.myactions.view", description: "Show the My Actions link in the sidebar" },
  { key: "nav.payslips.view", description: "Show the Payslips link in the sidebar" },
  { key: "nav.staffmeetings.view", description: "Show the Staff Meetings link in the sidebar" },
  { key: "nav.documents.view", description: "Show and access the Documents library in the sidebar" },
  { key: "nav.feedback.view", description: "Show the Feedback link in the sidebar" },
];

const NAV_VISIBILITY_KEYS = [
  "nav.dashboard.view",
  "nav.attendance.view",
  "nav.tasks.view",
  "nav.leave.view",
  "nav.kpis.view",
  "nav.myteam.view",
  "nav.approvals.view",
  "nav.reports.view",
  "nav.notifications.view",
  "nav.myactions.view",
  "nav.payslips.view",
  "nav.staffmeetings.view",
  "nav.documents.view",
  "nav.feedback.view",
];

// --- Default roles, matching current behavior exactly, plus one new
// example (BOARD_CHAIRMAN) showing how a role can grant real authority to
// a standalone board member with no staff account. ---
const ROLES = [
  {
    name: "EMPLOYEE",
    description: "Base staff access — self-service only",
    isSystemRole: true,
    permissionKeys: [...NAV_VISIBILITY_KEYS, "staff.meetings.view", "feedback.submit"],
  },
  {
    name: "COURSE_REP",
    description: "Course Representative — submits classroom & facility feedback with photo evidence (other modules assigned by Admin)",
    isSystemRole: false,
    permissionKeys: ["nav.feedback.view", "feedback.submit"],
  },
  {
    name: "SCHOOL_ADMIN",
    description: "School Administrator — receives classroom & facility feedback, reviews photo evidence, and logs repair/action decisions",
    isSystemRole: false,
    permissionKeys: [...NAV_VISIBILITY_KEYS, "employees.view", "feedback.submit", "feedback.manage"],
  },
  {
    name: "PA",
    description: "Personal Assistant / Executive Assistant — coordinates executive schedule, staff video meetings, correspondence, and visitors",
    isSystemRole: false,
    permissionKeys: [
      ...NAV_VISIBILITY_KEYS,
      "staff.meetings.manage",
      "staff.meetings.view",
      "employees.view",
      "ceo-schedule.manage",
      "correspondence.manage",
      "visitors.manage",
      "visitors.view",
    ],
  },
  {
    name: "SUPERVISOR",
    description: "Supervises direct reports — approves their tasks/leave, sets/records their KPI targets, views their reports",
    isSystemRole: true,
    permissionKeys: [...NAV_VISIBILITY_KEYS, "tasks.approve", "leave.approve", "kpi.manage", "kpi.view"],
  },
  {
    name: "ACCOUNTANT",
    description: "Prepares, calculates, and issues payslips, vouchers, and financial records",
    isSystemRole: true,
    permissionKeys: [
      ...NAV_VISIBILITY_KEYS,
      "employees.view",
      "payslips.manage",
      "payslips.create",
      "payslips.view.all",
      "vouchers.create",
      "vouchers.view.all",
      "budget.generate",
    ],
  },
  {
    name: "HR",
    description: "Manages employees and org-wide HR operations",
    isSystemRole: true,
    permissionKeys: [
      ...NAV_VISIBILITY_KEYS,
      "employees.view",
      "attendance.manage",
      "org.config.manage",
      "tasks.approve",
      "leave.approve",
      "kpi.manage",
      "kpi.view",
      "reports.view.department",
      "approvals.history.view.all",
      "board.view",
      "payslips.view.all",
      "payslips.manage",
      "staff.meetings.manage",
      "staff.meetings.view",
      "feedback.submit",
      "feedback.manage",
    ],
  },
  {
    name: "DEPUTY_CEO",
    description: "Company-wide oversight, one level below CEO",
    isSystemRole: true,
    permissionKeys: [
      ...NAV_VISIBILITY_KEYS,
      "employees.view",
      "tasks.approve",
      "tasks.assign.any",
      "leave.approve",
      "kpi.manage",
      "kpi.view",
      "reports.view.department",
      "reports.view.company",
      "budget.generate",
      "approvals.history.view.all",
      "board.manage",
      "board.decisions.manage",
      "board.view",
      "staff.meetings.manage",
      "staff.meetings.view",
      "feedback.submit",
      "feedback.manage",
    ],
  },
  {
    name: "CEO",
    description: "Full company-wide oversight",
    isSystemRole: true,
    permissionKeys: [
      ...NAV_VISIBILITY_KEYS,
      // Same reasoning as DEPUTY_CEO above.
      "employees.view",
      "tasks.approve",
      "tasks.assign.any",
      "leave.approve",
      "kpi.manage",
      "kpi.view",
      "reports.view.department",
      "reports.view.company",
      "budget.generate",
      "approvals.history.view.all",
      "org.config.manage",
      "board.manage",
      "board.decisions.manage",
      "board.view",
      "staff.meetings.manage",
      "staff.meetings.view",
      "feedback.submit",
      "feedback.manage",
    ],
  },
  {
    name: "SUPER_ADMIN",
    description: "Full system access, including role/permission configuration",
    isSystemRole: true,
    permissionKeys: PERMISSIONS.map((p) => p.key), // everything
  },
  {
    name: "BOARD_CHAIRMAN",
    description: "Example non-staff role — gives a standalone board member real authority (e.g. board oversight) without needing an Employee account",
    isSystemRole: false, // not a seeded default in the strict sense — demonstrates Super Admin creating a custom role
    permissionKeys: ["board.view"], // deliberately not board.members.manage — the Chairman title alone doesn't imply onboarding rights
  },
];

async function seedRolesAndPermissions() {
  const permissionRecords = {};
  for (const p of PERMISSIONS) {
    const record = await prisma.permission.upsert({
      where: { key: p.key },
      update: { description: p.description },
      create: p,
    });
    permissionRecords[p.key] = record;
  }

  const roleRecords = {};
  for (const r of ROLES) {
    const role = await prisma.role.upsert({
      where: { name: r.name },
      update: { description: r.description, isSystemRole: r.isSystemRole },
      create: { name: r.name, description: r.description, isSystemRole: r.isSystemRole },
    });
    roleRecords[r.name] = role;

    // Additive only — never deletes existing RolePermission rows. This is
    // deliberate: if Super Admin has already customized a role's
    // permissions through /admin/roles, re-running this seed (e.g. after
    // a fresh deploy adds new default permission keys) must not silently
    // wipe those customizations back to these hardcoded defaults. New
    // permissions this role should have by default get added; anything
    // Super Admin already changed stays exactly as they left it.
    if (r.permissionKeys.length > 0) {
      await prisma.rolePermission.createMany({
        data: r.permissionKeys.map((key) => ({ roleId: role.id, permissionId: permissionRecords[key].id })),
        skipDuplicates: true,
      });
    }
  }

  return roleRecords;
}

async function main() {
  console.log("Seeding UGBS EPPMS database...");

  const roles = await seedRolesAndPermissions();

  // Super Admin — the only account seeded. Everything else (departments,
  // office locations, other employees, board members, committees,
  // meetings, KPIs) gets created through the UI from here, by whoever
  // Super Admin grants access to.
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);

  const superAdmin = await prisma.employee.upsert({
    where: { email: "superadmin@ugbs.edu.gh" },
    update: {},
    create: {
      staffId: "UGBS-000",
      firstName: "System",
      lastName: "Administrator",
      email: "superadmin@ugbs.edu.gh",
      passwordHash,
      roleId: roles.SUPER_ADMIN.id,
    },
  });

  console.log("Seed complete:");
  console.log(`  Roles seeded: ${Object.keys(roles).join(", ")}`);
  console.log(`  Super Admin account: ${superAdmin.email}`);
  console.log(`  Password: ${SEED_PASSWORD}`);
  console.log("");
  console.log("Nothing else was seeded — log in as Super Admin and add everything else");
  console.log("(departments, office locations, employees, board members, KPIs, etc.) through the app.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });