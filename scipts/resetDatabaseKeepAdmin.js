/**
 * Wipes the database except:
 *   - Role, Permission, RolePermission (kept fully intact)
 *   - Employee rows currently holding the SUPER_ADMIN role (kept, everyone else deleted)
 *
 * Everything else — Attendance, Tasks, Leave, Projects, Vouchers, Notices,
 * the entire Board Governance module, Notifications, RefreshTokens,
 * Departments, Office Locations, KPIs, NavItems, all of it — is deleted.
 *
 * This disables MySQL foreign-key checks for the duration of the wipe so
 * table order doesn't matter, then re-enables them. THIS IS IRREVERSIBLE.
 * Make sure you have a backup before running this.
 *
 * Usage:
 *   node scripts/resetDatabaseKeepAdmin.js --confirm
 *
 * Running it without --confirm does a dry run: it prints exactly what it
 * would do (including which Employee rows would survive) and exits
 * without touching anything.
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// Every table to fully wipe. Order doesn't matter — FK checks are off for
// the duration of the wipe.
const TABLES_TO_WIPE = [
    "TaskEvidence",
    "TaskUpdate",
    "ApprovalStep",
    "Approval",
    "Attendance",
    "Task",
    "LeaveRequest",
    "Notification",
    "RefreshToken",
    "Target",
    "KPI",
    "ProjectMember",
    "Contribution",
    "Project",
    "CommitteeMembership",
    "ConflictOfInterestDeclaration",
    "Committee",
    "MeetingInvitation",
    "MeetingAttendance",
    "BoardDocument",
    "MinutesVersion",
    "Minutes",
    "DecisionDocument",
    "Action",
    "Decision",
    "VoteBallot",
    "Vote",
    "BoardMeeting",
    "BoardEvaluation",
    "BoardMember",
    "VoucherLineItem",
    "Voucher",
    "Notice",
    "NavItem",
    "OfficeLocation",
    "Department",
];

async function main() {
    const confirmed = process.argv.includes("--confirm");

    const superAdmins = await prisma.employee.findMany({
        where: { role: { name: "SUPER_ADMIN" } },
        select: { id: true, staffId: true, firstName: true, lastName: true, email: true },
    });

    if (superAdmins.length === 0) {
        console.error(
            "No Employee currently holds the SUPER_ADMIN role — refusing to run. " +
            "This would wipe every employee with nothing left to log in with."
        );
        process.exit(1);
    }

    console.log("Employees that will be KEPT (hold the SUPER_ADMIN role):");
    for (const e of superAdmins) {
        console.log(`  - ${e.firstName} ${e.lastName} (${e.staffId}, ${e.email})`);
    }
    console.log(`\nTables that will be fully wiped:\n  ${TABLES_TO_WIPE.join(", ")}`);
    console.log("\nAll other Employee rows will be deleted.");
    console.log("Role, Permission, and RolePermission are left untouched.\n");

    if (!confirmed) {
        console.log('Dry run only — nothing was changed. Re-run with "--confirm" to actually do this.');
        await prisma.$disconnect();
        return;
    }

    console.log("Running for real — this cannot be undone.\n");

  await prisma.$transaction(
  async (tx) => {
    await tx.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS = 0;");

    for (const table of TABLES_TO_WIPE) {
      await tx.$executeRawUnsafe(`DELETE FROM \`${table}\`;`);
      console.log(`  Wiped ${table}`);
    }

    const superAdminIds = superAdmins.map((e) => e.id);

    const deletedEmployees = await tx.employee.deleteMany({
      where: { id: { notIn: superAdminIds } },
    });

    console.log(
      `  Wiped Employee (kept ${superAdminIds.length}, removed ${deletedEmployees.count})`
    );

    await tx.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS = 1;");
  },
  {
    timeout: 120000,
  }
);

    console.log("\nDone. Role, Permission, RolePermission, and the SUPER_ADMIN account(s) above are intact.");
}

main()
    .catch((err) => {
        console.error("Reset failed:", err);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());