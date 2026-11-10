const prisma = require("../config/prisma");

async function up() {
  const permissions = [
    { key: "payslips.manage", description: "Create, edit, issue, and manage all employee payslips" },
    { key: "payslips.create", description: "Fill and create staff payslips" },
    { key: "payslips.view.all", description: "View all staff payslips across the organization" },
    { key: "nav.payslips.view", description: "Show the Payslips link in the sidebar" },
  ];

  console.log("Upserting payslip permissions...");
  const permMap = {};
  for (const p of permissions) {
    const rec = await prisma.permission.upsert({
      where: { key: p.key },
      update: { description: p.description },
      create: p,
    });
    permMap[p.key] = rec.id;
  }

  // Ensure ACCOUNTANT role exists
  console.log("Upserting ACCOUNTANT role...");
  const accountantRole = await prisma.role.upsert({
    where: { name: "ACCOUNTANT" },
    update: { description: "Prepares, calculates, and issues payslips, vouchers, and financial records" },
    create: {
      name: "ACCOUNTANT",
      description: "Prepares, calculates, and issues payslips, vouchers, and financial records",
      isSystemRole: true,
    },
  });

  // Grant accountant all payslip permissions + default nav
  const accountantPermKeys = [
    "nav.dashboard.view",
    "nav.payslips.view",
    "nav.vouchers.view",
    "employees.view",
    "payslips.manage",
    "payslips.create",
    "payslips.view.all",
    "vouchers.create",
  ];

  for (const key of accountantPermKeys) {
    const perm = await prisma.permission.findUnique({ where: { key } });
    if (perm) {
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: accountantRole.id,
            permissionId: perm.id,
          },
        },
        update: {},
        create: {
          roleId: accountantRole.id,
          permissionId: perm.id,
        },
      });
    }
  }

  // Grant HR role the payslips.view.all, payslips.manage, and nav.payslips.view permissions
  const hrRole = await prisma.role.findUnique({ where: { name: "HR" } });
  if (hrRole) {
    const hrKeys = ["payslips.view.all", "payslips.manage", "nav.payslips.view"];
    for (const key of hrKeys) {
      if (permMap[key]) {
        await prisma.rolePermission.upsert({
          where: {
            roleId_permissionId: {
              roleId: hrRole.id,
              permissionId: permMap[key],
            },
          },
          update: {},
          create: {
            roleId: hrRole.id,
            permissionId: permMap[key],
          },
        });
      }
    }
  }

  // Grant all staff roles nav.payslips.view so they can view their own payslips
  const staffRoles = await prisma.role.findMany({
    where: { name: { in: ["EMPLOYEE", "SUPERVISOR", "DEPUTY_CEO", "CEO"] } },
  });

  for (const r of staffRoles) {
    if (permMap["nav.payslips.view"]) {
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: r.id,
            permissionId: permMap["nav.payslips.view"],
          },
        },
        update: {},
        create: {
          roleId: r.id,
          permissionId: permMap["nav.payslips.view"],
        },
      });
    }
  }

  console.log("Migration complete!");
}

up()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
