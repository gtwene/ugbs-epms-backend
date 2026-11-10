// One-time backfill for the Task History feature.
//
// Any task that reached status COMPLETED before the `archived`/`archivedAt`
// fields existed (or before syncStatusFromApproval/completeTask() were
// wired up to set them) has `archived: false` sitting in the database
// forever, even though it's genuinely done. The Task History query now
// self-heals for reads (it treats status COMPLETED as archived-worthy
// regardless of the flag), so this script isn't strictly required — but
// running it once brings the actual data in line with what it should be,
// which keeps direct DB queries/reports consistent too.
//
// Run once with:  node scripts/backfillArchivedTasks.js
//
// Safe to run more than once — it only touches rows where archived is
// still false, so a second run is a no-op.

const prisma = require("../config/prisma");

async function main() {
  const result = await prisma.task.updateMany({
    where: {
      status: "COMPLETED",
      archived: false,
    },
    data: {
      archived: true,
      archivedAt: new Date(),
    },
  });

  console.log(`Backfilled ${result.count} completed task(s) into Task History.`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("Backfill failed:", err);
  await prisma.$disconnect();
  process.exit(1);
});