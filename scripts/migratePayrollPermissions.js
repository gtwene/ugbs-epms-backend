const prisma = require("../config/prisma");

async function up() {
  const permissions = [
    { key: "payroll.manage", description: "Create, edit, submit, and manage batch payroll runs and employee compensations" },
    { key: "payroll.view", description: "View batch payroll runs, employee compensations, and statutory deduction schedules" },
    { key: "payroll.approve", description: "Review, approve, or return submitted monthly payroll runs for the organization" },
    { key: "nav.payroll.view", description: "Show the Payroll link in the sidebar" },
  ];

  console.log("Upserting payroll permissions...");
  const permMap = {};
  for (const p of permissions) {
    const rec = await prisma.permission.upsert({
      where: { key: p.key },
      update: { description: p.description },
      create: p,
    });
    permMap[p.key] = rec.id;
  }

  // Define role grants
  const roleGrants = [
    {
      roleName: "ACCOUNTANT",
      permissions: ["payroll.manage", "payroll.view", "nav.payroll.view"],
    },
    {
      roleName: "HR",
      permissions: ["payroll.manage", "payroll.view", "nav.payroll.view"],
    },
    {
      roleName: "CEO",
      permissions: ["payroll.approve", "payroll.view", "nav.payroll.view"],
    },
    {
      roleName: "DEPUTY_CEO",
      permissions: ["payroll.approve", "payroll.view", "nav.payroll.view"],
    },
    {
      roleName: "SUPER_ADMIN",
      permissions: ["payroll.manage", "payroll.view", "payroll.approve", "nav.payroll.view"],
    },
  ];

  for (const grant of roleGrants) {
    const role = await prisma.role.findUnique({ where: { name: grant.roleName } });
    if (!role) {
      console.log(`Role ${grant.roleName} not found, skipping.`);
      continue;
    }

    for (const permKey of grant.permissions) {
      const permId = permMap[permKey];
      if (!permId) continue;

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: permId,
          },
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId: permId,
        },
      });
    }
    console.log(`Updated permissions for role ${grant.roleName}`);
  }

  console.log("Payroll permissions migration completed successfully.");
}

up()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
