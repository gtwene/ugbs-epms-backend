const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  console.log("Migrating Staff Meeting permissions...");

  const permissions = [
    { key: "staff.meetings.manage", description: "Create, schedule, edit, and cancel staff video meetings" },
    { key: "staff.meetings.view", description: "View staff meetings and join Daily.co video calls" },
    { key: "nav.staffmeetings.view", description: "Show Staff Meetings in navigation" },
  ];

  const permMap = {};
  for (const p of permissions) {
    const rec = await prisma.permission.upsert({
      where: { key: p.key },
      update: { description: p.description },
      create: p,
    });
    permMap[p.key] = rec.id;
    console.log(`Permission ensured: ${p.key}`);
  }

  // Ensure PA role exists
  const paRole = await prisma.role.upsert({
    where: { name: "PA" },
    update: { description: "Personal Assistant / Executive Assistant — coordinates executive schedule, staff meetings, correspondence, and visitors" },
    create: {
      name: "PA",
      description: "Personal Assistant / Executive Assistant — coordinates executive schedule, staff meetings, correspondence, and visitors",
      isSystemRole: false,
    },
  });
  console.log(`PA role ensured (ID: ${paRole.id})`);

  // Define role grants
  const roleGrants = [
    {
      roleName: "SUPER_ADMIN",
      permissions: ["staff.meetings.manage", "staff.meetings.view", "nav.staffmeetings.view"],
    },
    {
      roleName: "CEO",
      permissions: ["staff.meetings.manage", "staff.meetings.view", "nav.staffmeetings.view"],
    },
    {
      roleName: "DEPUTY_CEO",
      permissions: ["staff.meetings.manage", "staff.meetings.view", "nav.staffmeetings.view"],
    },
    {
      roleName: "HR",
      permissions: ["staff.meetings.manage", "staff.meetings.view", "nav.staffmeetings.view"],
    },
    {
      roleName: "PA",
      permissions: [
        "staff.meetings.manage",
        "staff.meetings.view",
        "nav.staffmeetings.view",
        "nav.dashboard.view",
        "nav.attendance.view",
        "nav.tasks.view",
        "nav.leave.view",
        "nav.notifications.view",
        "nav.notices.view",
        "employees.view",
        "ceo-schedule.manage",
        "correspondence.manage",
        "visitors.manage",
        "visitors.view",
      ],
    },
    {
      roleName: "SUPERVISOR",
      permissions: ["staff.meetings.view", "nav.staffmeetings.view"],
    },
    {
      roleName: "ACCOUNTANT",
      permissions: ["staff.meetings.view", "nav.staffmeetings.view"],
    },
    {
      roleName: "EMPLOYEE",
      permissions: ["staff.meetings.view", "nav.staffmeetings.view"],
    },
  ];

  for (const grant of roleGrants) {
    const role = await prisma.role.findUnique({ where: { name: grant.roleName } });
    if (!role) {
      console.log(`Role ${grant.roleName} not found, skipping grant.`);
      continue;
    }

    for (const key of grant.permissions) {
      const perm = await prisma.permission.findUnique({ where: { key } });
      if (perm) {
        await prisma.rolePermission.upsert({
          where: {
            roleId_permissionId: {
              roleId: role.id,
              permissionId: perm.id,
            },
          },
          update: {},
          create: {
            roleId: role.id,
            permissionId: perm.id,
          },
        });
      }
    }
    console.log(`Granted permissions to role ${grant.roleName}`);
  }

  console.log("Staff meeting permissions migration complete!");
}

main()
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
